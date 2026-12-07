import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { baselineReport, summarizeReservations } from './baseline-report.mjs'
const hash=s=>createHash('sha256').update(s).digest('hex')
const cap=1180000

test('conservative reservations are not confirmed token usage, including after reopen', () => {
  const identity='meter', led=[{identity,cap,type:'reserve',id:1,bound:1052672}]
  assert.deepEqual(summarizeReservations(led,identity,cap),{settled:0,reservedUnsettled:1052672,unsettledRequests:1,reserveCount:1,incongruent:false})
  const s={identity,cap,type:'settle',id:1,total:300}
  assert.equal(summarizeReservations([...led,s],identity,cap).settled,300)
  assert.throws(()=>summarizeReservations([...led,s,s],identity,cap),/duplicate/)
})

test('reads both live windows, preserves partial 429, and refuses reuse of the pending task', () => {
  const root=mkdtempSync(join(tmpdir(),'alaira-baseline-report-'))
  const manifest={stage:'baseline-held-in-only',tasks:Array.from({length:12},(_,i)=>({id:'task-'+i}))}
  const digest=hash(JSON.stringify(manifest))
  writeFileSync(join(root,'mix-baseline-disclosure.draft.json'),JSON.stringify({...manifest,digest}))
  const put=(name,id,complete)=>{
    const d=join(root,name), identity=hash(name), meter=hash(identity+id)
    mkdirSync(d,{recursive:true})
    writeFileSync(join(d,'plan.json'),JSON.stringify({identity,digest,cap,live:true,cases:12}))
    const rows=[{identity:meter,cap,type:'reserve',id:1,bound:1052672}]
    if(complete) rows.push({identity:meter,cap,type:'settle',id:1,total:345})
    writeFileSync(join(d,id+'.tokens.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n'))
    writeFileSync(join(d,'attempts.jsonl'),JSON.stringify({identity,task:id,live:true,complete,status:complete?'pass':'incomplete',
      reportedCost:complete?{complete:true,total:345}:null,violations:complete?0:null,rateLimit:complete?null:'daily'}))
    writeFileSync(join(d,'egress.jsonl'),JSON.stringify({task:id,arm:'base',decision:'forwarded',status:complete?200:429}))
  }
  put('mix-approved-baseline-v1','task-0',false)
  put('mix-approved-baseline-after-daily-v1','task-1',true)
  const r=baselineReport(root,digest)
  assert.equal(r.completed,1)
  assert.equal(r.traffic.quota429,1)
  assert.equal(r.notStarted,10)
  assert.deepEqual(r.usage,{knownTokens:345,unconfirmedReservationCeiling:1052672,requestsWithoutSettlement:1})
  assert.equal(r.officialVerdict,null)
  put('mix-approved-baseline-after-daily-v1','task-0',true)
  assert.throws(()=>baselineReport(root,digest),/duplicate task/)
})

test('matches final attempt usage without discarding already billed incomplete work',()=>{
  const root=mkdtempSync(join(tmpdir(),'alaira-baseline-retry-'))
  const manifest={stage:'baseline-held-in-only',tasks:Array.from({length:12},(_,i)=>({id:'task-'+i}))}
  const digest=hash(JSON.stringify(manifest)), identity=hash('retry'), task='task-0', mid=hash(identity+task)
  writeFileSync(join(root,'mix-baseline-disclosure.draft.json'),JSON.stringify({...manifest,digest}))
  const dir=join(root,'mix-approved-baseline-after-daily-v1'); mkdirSync(dir)
  writeFileSync(join(dir,'plan.json'),JSON.stringify({identity,digest,cap,live:true,cases:12}))
  const entries=[{type:'reserve',id:1,bound:1000},{type:'settle',id:1,total:100},{type:'reserve',id:2,bound:1000},{type:'settle',id:2,total:180}]
  writeFileSync(join(dir,task+'.tokens.jsonl'),entries.map(x=>JSON.stringify({identity:mid,cap,...x})).join('\n'))
  const row={identity,task,live:true}
  const previous={...row,complete:false,status:'incomplete',budget:{charged:100,unsettled:0,discrepant:false}}
  const latest={...row,complete:true,status:'pass',violations:0,reportedCost:{complete:true,total:180},budget:{charged:280,unsettled:0,discrepant:false}}
  const save=()=>writeFileSync(join(dir,'attempts.jsonl'),[previous,latest].map(x=>JSON.stringify(x)).join('\n'))
  save()
  const success=baselineReport(root,digest)
  assert.equal(success.completed,1); assert.equal(success.usage.knownTokens,280)
  latest.reportedCost.total=280; save()
  assert.equal(baselineReport(root,digest).completed,0)
})
