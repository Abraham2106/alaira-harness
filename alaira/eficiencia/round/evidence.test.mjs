import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sha256 } from './evidence.mjs'
import { analyze, checkHeldOutPrerequisites, verdict } from '../../efficiency-report.mjs'
import { createGenerationEnvelope } from './budget.mjs'
import { candidateSurfaceChecks } from './surface.mjs'

const root = () => mkdtempSync(join(tmpdir(), 'alaira-evidence-'))
const dev = Array.from({length:12},(_,i)=>'dev-'+i), held = Array.from({length:6},(_,i)=>'held-'+i)
const pins = Object.fromEntries(['catalog','splits','effectiveBase','effectiveCandidate','evaluator'].map(k=>[k,sha256(k)]))
function write(at, round, { stage=0, rehearsal=false, mutateRows=rows=>rows, planOverrides={}, noFixtures=false }={}) {
  const dir = join(at,'.runtime','efficiency',round)
  mkdirSync(dir,{recursive:true})
  const stamp = at => new Date(1000*at).toISOString()
  const body={version:3,round,partition:stage===2?'heldOut':'heldIn',repetition:stage===1?2:1,tasks:stage===2?held:dev,
    model:'tinsel',taskTokenBudget:120000,maxOutput:4096,change:{contextBoundary:true},baseComponents:{},pins,...(rehearsal?{rehearsal}:{}),...planOverrides}
  const digest=sha256(JSON.stringify(body)), frozenAt=stamp(100+stage*10)
  writeFileSync(join(dir,'plan.json'),JSON.stringify({...body,digest,frozenAt}))
  writeFileSync(join(dir,'preflight.json'),JSON.stringify({planDigest:digest,manifestDigest:sha256('fixture'),at:frozenAt,
    passed:true,checks:{fixture:true},firstRequestBytes:{base:32828,candidate:21962}}))
  const attempt=(task,arm,status='pass',total=arm==='candidate'?30000:50000,n=1)=>({task,arm,status,attempt:n,wallMs:100,
    budget:{strict:true},cost:{unit:'tokens',total,modelCalls:1,complete:true},usage:{inputTokens:total-1,outputTokens:1},policyAudit:{state:'complete',violations:0}})
  const rows=noFixtures ? [{task:dev[0],arm:'base',attempt:1,status:'infra',category:'rate-limit-daily',wallMs:100,
    cost:{unit:'tokens',total:8,modelCalls:5,complete:false}},{terminal:'paused-daily',completePairs:0,of:12}]
    : [...body.tasks.flatMap(t=>[attempt(t,'base'),attempt(t,'candidate')]),{terminal:'complete',completePairs:body.tasks.length,of:body.tasks.length}]
  writeFileSync(join(dir,'receipts.jsonl'),mutateRows(rows,attempt).map(row=>JSON.stringify({planDigest:digest,at:stamp(101+stage*10),...row})).join('\n')+'\n')
}

test('v3 keeps mock bytes, one daily 429, and partial physical spend even with no paired rows',()=>{
  const at=root()
  write(at,'interrupted',{rehearsal:true,noFixtures:true})
  const r=analyze('interrupted',at)
  assert.deepEqual(r.sections.mockRequestBytes,{base:32828,candidate:21962})
  assert.equal(r.coverage.completePairs,0)
  assert.equal(r.coverage.tasks,12)
  assert.deepEqual(r.coverage.infraByCategory,{'rate-limit-daily':1})
  assert.deepEqual([r.observedSpend.calls,r.observedSpend.partialTokens],[5,8])
  assert.equal(r.screen,'pending-coverage')
})

test('independent sequential stages may verify; using the same stage twice or rehearsal never verifies',()=>{
  const at=root()
  write(at,'first')
  write(at,'repeat',{stage:1})
  write(at,'held',{stage:2,planOverrides:{developmentRounds:['first','repeat']}})
  const heldPlan=JSON.parse(readFileSync(join(at,'.runtime','efficiency','held','plan.json'),'utf8'))
  assert.equal(checkHeldOutPrerequisites(['first','repeat'],heldPlan,at),true)
  assert.equal(checkHeldOutPrerequisites(['first','first'],heldPlan,at),false)
  assert.equal(verdict(['first','repeat','held'],at).verdict,'verified-efficiency-not-promoted')
  assert.equal(verdict(['first','first','held'],at).verdict,'pending-design')
  write(at,'fake',{stage:1,rehearsal:true})
  assert.equal(verdict(['first','fake','held'],at).verdict,'pending-design')
  write(at,'drift',{stage:1,planOverrides:{pins:{...pins,effectiveBase:sha256('edited prompt')}}})
  assert.equal(verdict(['first','drift','held'],at).verdict,'pending-design')
})

test('duplicate completed rows are invalid; due retries must finish and fit in remaining budget',()=>{
  const at=root()
  write(at,'dupe',{mutateRows:r=>[r[0],...r]})
  assert.throws(()=>analyze('dupe',at),/duplicate completed attempt/)
  write(at,'missing',{mutateRows:r=>r.map((v,i)=> i ? v : {...v,status:'fail'})})
  assert.deepEqual(analyze('missing',at).coverage.missingControl,[dev[0]])
  write(at,'over',{mutateRows:(r,attempt)=>[{...r[0],status:'fail'},attempt(dev[0],'base','pass',100000,2),...r.slice(1)]})
  assert.deepEqual(analyze('over',at).budget.over,[{task:dev[0],arm:'base'}])
  assert.equal(analyze('over',at).screen,'pending-design')
})

test('reports timing p50s per arm, summing control retries and requiring every receipt to have timing',()=>{
  const at=root()
  write(at,'timed',{planOverrides:{tasks:dev.slice(0,3)},mutateRows:(rows,attempt)=>{
    const timed=rows.map(row=>{
      if (row.terminal || (row.arm==='candidate' && row.task===dev[0])) return row
      const i=dev.indexOf(row.task)
      return {...row,timing:{gapWaitMs:[10,20,30][i],providerMs:[20,50,10][i]}}
    })
    const retry={...attempt(dev[0],'base','pass',50_000,2),timing:{gapWaitMs:30,providerMs:70}}
    return [{...timed[0],status:'fail'},retry,...timed.slice(1)]
  }})
  const r=analyze('timed',at)
  assert.deepEqual(r.base.timing,{p50:{gapWaitMs:20,providerMs:20,localMs:60}})
  assert.deepEqual(r.control.timing,{p50:{gapWaitMs:30,providerMs:50,localMs:60}})
  assert.equal(r.candidate.timing,null)
})

test('context ablation must retain bundled text; tool ablation compares full retained schemas',()=>{
  const mk=(keys,skills,toolsDigest='all')=>({toolsDigest,toolNames:keys,toolSchemas:keys.map(name=>({name,digest:name})),
    user:[{kind:'skill-catalog',text:['start','<available_skills>',...skills.map(([id,d])=>'- '+String.fromCharCode(96)+id+String.fromCharCode(96)+': '+d),'</available_skills>','end'].join('\n')}]})
  const base=mk(['a','b'],[['repo','R'],['dsh-doc','D'],['other','O']])
  base.user.push({kind:'inherited-instructions',text:'AGENTS'})
  assert.equal(candidateSurfaceChecks({contextBoundary:true},base,mk(['a','b'],[['dsh-doc','D'],['other','O']]),x=>x==='repo').residualCatalogExpected,true)
  assert.equal(candidateSurfaceChecks({contextBoundary:true},base,mk(['a','b'],[['other','O']]),x=>x==='repo').residualCatalogExpected,false)
  assert.equal(candidateSurfaceChecks({contextBoundary:true},base,mk(['a','b'],[['dsh-doc','changed'],['other','O']]),x=>x==='repo').residualCatalogExpected,false)
  const lean={...base,toolsDigest:'lean',toolNames:['a'],toolSchemas:base.toolSchemas.slice(0,1)}
  assert.deepEqual(Object.values(candidateSurfaceChecks({tools:['a']},base,lean,()=>false)),[true,true,true])
  // systemPrompt: everything but the system prompt must stay identical.
  assert.deepEqual(Object.values(candidateSurfaceChecks({systemPrompt:'minimal'},base,{...base,systemDigest:'short'},()=>false)),[true,true,true])
  assert.equal(candidateSurfaceChecks({systemPrompt:'minimal'},base,lean,()=>false).toolSchemasExpected,false)
  assert.equal(candidateSurfaceChecks({systemPrompt:'minimal'},base,mk(['a','b'],[['other','O']]),()=>false).residualCatalogExpected,false)
})

test('each dispatch reserves the conservative bound and never assumes unknown usage is free',()=>{
  const budget = createGenerationEnvelope(70, req => req.bound)
  assert.equal(budget.reserve({bound:50}),true)
  assert.equal(budget.reserve({bound:21}),false)
  assert.equal(budget.reserve({}),false)
  assert.equal(budget.remaining(),20)
  assert.equal(budget.reserve({bound:20}),true)
  assert.equal(budget.remaining(),0)
})

test('counts repeated and unclassified infrastructure failures independently of window closures', () => {
  const at = root()
  write(at, 'categories', { noFixtures: true, mutateRows: ([failure, terminal]) => [
    failure, { ...failure, category: undefined }, failure, { ...failure, category: '__proto__' }, terminal,
  ] })
  const { coverage } = analyze('categories', at)
  assert.equal(coverage.infraRows, 4)
  assert.deepEqual(coverage.infraByCategory, { 'rate-limit-daily': 2, unknown: 1, ['__proto__']: 1 })
})

test('late attempts invalidate a nominally complete round and the next stage chronology', () => {
  const at = root()
  write(at, 'first', { mutateRows: rows => [
    { ...rows[0], status: 'infra', at: new Date(115000).toISOString() }, ...rows,
  ] })
  write(at, 'repeat', { stage: 1 })
  write(at, 'held', { stage: 2, planOverrides: { developmentRounds: ['first', 'repeat'] } })
  const result = verdict(['first', 'repeat', 'held'], at)
  assert.equal(result.rounds[0].checks.terminalComplete, false)
  assert.equal(result.checks.ordered, false)
  assert.equal(result.verdict, 'pending-design')
})
