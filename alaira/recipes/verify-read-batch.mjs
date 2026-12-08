import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {proposeBoundedReadBatch} from './propose-read-batch.mjs'
import {profileMeteredArms} from './profile-scout-metering.mjs'
import {replayBudget} from './replay-read-budget.mjs'

const path=id=>join('.runtime/campaigns','scout-'+id,'receipts.jsonl')
const read=id=>readFileSync(path(id),'utf8').trim().split(/\r?\n/).map(JSON.parse)
const [wirePlan,...wireRows]=read('read-batch-wire1')
const wire=wireRows.find(row=>row.wireRequests)
if(wireRows.at(-1)?.terminal!=='complete'||wire?.ambientRequests!==0||wire.batchHintsOnWire?.join(',')!=='false,true'||
   wire.requestShapes[0]?.toolSchemaBytes!==wire.requestShapes[1]?.toolSchemaBytes||
   wire.requestShapes[0]?.otherMessageBytes!==wire.requestShapes[1]?.otherMessageBytes) throw Error('Missing clean local wire comparison')
const id=existsSync(path('tinsel-read-batch2'))?'tinsel-read-batch2':'tinsel-read-batch1'
const [plan,...rows]=read(id)
const expected=proposeBoundedReadBatch(JSON.parse(readFileSync('alaira/recipes/tinsel/paced-process-profile.json','utf8')))
const fields=['surface','inputBoundaryDigest','tasks','arms','policy','readBatch','learned','requestGapMs','paceDigest','observerDigest','surfaceDigest']
if(plan.surface!=='read-batch'||plan.requestGapMs!==8000||plan.route?.model!=='stealth/tinsel-alpha'||
  JSON.stringify(plan.readBatch)!==JSON.stringify(expected)||fields.some(k=>JSON.stringify(plan[k])!==JSON.stringify(wirePlan[k])))
  throw Error('Live batch changed the locked comparison')
const score=JSON.parse(execFileSync('python',['-B','alaira-core/scripts/rsi-score-scout.py',path(id)],{encoding:'utf8',windowsHide:true}))
const b=score.pairedSummaries.base,t=score.pairedSummaries.target
const clean=score.complete&&score.observedPairs===4&&score.contextBoundaryMatchesLocalGuard&&
  [b,t].every(x=>x.verified===4&&x.auditsComplete===4&&x.toolReceiptsComplete===4&&x.knownViolations===0)&&t.toolErrors<=b.toolErrors
const completed=rows.filter(x=>x.arm)
const expectedOrder=plan.tasks.flatMap(({id},i)=>(i%2===0?['base','target']:['target','base']).map(arm=>({id,arm})))
if(completed.length>expectedOrder.length||completed.some((row,i)=>row.task!==expectedOrder[i].id||row.arm!==expectedOrder[i].arm))
  throw Error('Observed arm order differs from the frozen plan')
const profiles=clean?['base','target'].map(arm=>profileMeteredArms(completed.filter(x=>x.arm===arm),arm)):null
const decision=!score.complete?'indeterminate':clean&&score.tokenSavingsFraction>=0.20?'worth-followup':'did-not-pass-development-screen'
const originalNames=['canary','count','dispatch','backup']
const baselineFields=['inputBoundaryDigest','policy','requestGapMs','paceDigest','observerDigest','surfaceDigest',
  'taskDeadlineMs','completionLimitPerGeneration','route']
const reference=clean?originalNames.map((name,i)=>{
  const [old,base,,end]=read('tinsel-readlabel-'+name+'paced1')
  if(old.surface!=='read-label'||old.arms.base!==plan.arms.base||old.tasks.length!==1||
    JSON.stringify(old.tasks[0])!==JSON.stringify(plan.tasks[i])||end?.terminal!=='complete'||base?.arm!=='base'||
    baselineFields.some(k=>JSON.stringify(old[k])!==JSON.stringify(plan[k])))
    throw Error('Archived fixed control is not a matched baseline')
  return base
}):null
const liveBase=completed.filter(row=>row.arm==='base')
const budgets=clean?Object.fromEntries([6000,12000,24000,48000].map(k=>[k,
  {oneFixedAttempt:replayBudget(liveBase.map(row=>[row]),k),
   upToTwoFixedAttempts:replayBudget(liveBase.map((row,i)=>[row,reference[i]]),k),
   oneTreatmentAttempt:replayBudget(completed.filter(row=>row.arm==='target').map(row=>[row]),k)}])):null
console.log(JSON.stringify({decision,score,profiles,budgets,limitation:'Offline budget replay, not a live aggregate cap or a promotion.'},null,2))
