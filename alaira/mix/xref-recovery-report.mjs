import {createHash} from 'node:crypto'
import {existsSync,readFileSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {readMixAttemptReceipts} from '../eficiencia/round/attempt-receipt.ts'
import {summarizeReservations} from './baseline-report.mjs'
const root=resolve(process.argv[2]??'.runtime/campaigns')
const ids=['ax-xref-02-quarry','ax-xref-06-summit','ax-xref-07-estuary']
const versions=[['mix-approved-xref-recovery-v1','16k'],['mix-approved-xref-measured-v2','measurement-only']]
const jsonl=f=>existsSync(f)?readFileSync(f,'utf8').split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s)):[]
const hash=s=>createHash('sha256').update(s).digest('hex')
const nat=x=>Number.isSafeInteger(x)&&x>=0
function actual(dir,id) {
 const sent=new Set(), settled=new Map()
 for(const row of jsonl(join(dir,id+'.usage.jsonl'))) {
  if(!nat(row.call)||row.call<1) throw Error('invalid measured call')
  if(row.type==='dispatch' && !sent.has(row.call)) sent.add(row.call)
  else if(row.type==='usage' && sent.has(row.call) && !settled.has(row.call) && nat(row.total)) settled.set(row.call,row.total)
  else throw Error('inconsistent measured ledger')
 }
 return {settled:[...settled.values()].reduce((a,b)=>a+b,0),unsettledRequests:sent.size-settled.size,reserveCount:sent.size,incongruent:false}
}
const tasks=ids.map(id=>({id,attempts:[]}))
for(const [window,mode] of versions){
 const dir=join(root,window), planFile=join(dir,'plan.json')
 if(!existsSync(planFile)) continue
 const plan=JSON.parse(readFileSync(planFile,'utf8'))
 if(!plan.live||JSON.stringify(plan.cohort)!==JSON.stringify(ids)||(mode==='16k'?plan.outputLimit!==16384:plan.outputLimit!==null)) throw Error('unexpected recovery plan')
 const attemptPath=join(dir,'attempts.jsonl')
 const rows=existsSync(attemptPath)?readMixAttemptReceipts(attemptPath):[]
 if(rows.some(row=>row.identity!==plan.identity||!ids.includes(row.task))) throw Error('unexpected recovery receipt')
 for(const t of tasks){
  const row=rows.filter(x=>x.task===t.id).at(-1)
  const ledger=mode==='16k'?summarizeReservations(jsonl(join(dir,t.id+'.tokens.jsonl')),hash(plan.identity+t.id),plan.cap,{settleBeforeNext:true}):actual(dir,t.id)
  if(!row&&!ledger.reserveCount) continue
  const summary=join(dir,t.id+'.summary.txt')
  const eligible=row?.complete===true&&['pass','fail'].includes(row.status)&&row.cost?.complete===true&&row.cost.total===ledger.settled&&row.egress?.forwarded===ledger.reserveCount&&!ledger.unsettledRequests&&!ledger.incongruent&&existsSync(summary)&&statSync(summary).size>0
  t.attempts.push({mode,status:eligible?row.status:row?'incomplete':'running-or-interrupted',tokens:ledger.settled,calls:row?.egress?.forwarded??ledger.reserveCount,
    unsettled:ledger.unsettledRequests,violations:row?.violations??null,failure:row?.evaluatorFailure??null,rateLimit:row?.rateLimit??null,summary:eligible?join(window,t.id+'.summary.txt'):null})
 }
}
console.log(JSON.stringify({scope:'development-three-case-recovery',completed:tasks.filter(t=>t.attempts.some(a=>a.summary)).length,tasks},null,2))
