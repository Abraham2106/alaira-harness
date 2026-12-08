import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {replayBudget} from './replay-read-budget.mjs'

const runtime='.runtime/campaigns'
const read = file => readFileSync(file,'utf8').trim().split(/\r?\n/).map(JSON.parse)
const run=process.argv[2]??'scout-tinsel-readlabel-reverse1'
if(!['scout-tinsel-readlabel-reverse1','scout-tinsel-readlabel-reverse2'].includes(run)) throw Error('Unknown replica')
const path=join(runtime,run,'receipts.jsonl')
const [plan,...outcomes]=read(path)
const armRows=outcomes.filter(r=>r.arm)
const sources=['canary','count','dispatch','backup'].map(name=>read(join(runtime,'scout-tinsel-readlabel-'+name+'paced1','receipts.jsonl')))
const fields=['version','surface','inputBoundaryDigest','success','policy','arms','completionLimitPerGeneration',
  'taskDeadlineMs','requestGapMs','observerDigest','surfaceDigest','paceDigest','readLabelDigest','learned','route']
if(plan.replication!=='reverse-order-all-four' || plan.order?.join(',')!=='target,base' || plan.tasks?.length!==4)
  throw Error('Unexpected replication manifest')
const names=['canary','count','dispatch','backup']
const overlays=['context-boundary.yml','observations.yml','pace.yml','read-label.yml','route.yml']
const normalizedOverlay=(run,file)=>readFileSync(join(runtime,run,file),'utf8').replaceAll(run,'<RUN>')
for(let i=0;i<sources.length;i++){
  const sourceRun='scout-tinsel-readlabel-'+names[i]+'paced1'
  if(overlays.some(file=>normalizedOverlay(sourceRun,file)!==normalizedOverlay(run,file)))
    throw Error('Generated overlay mismatch beyond output directory')
  const [source,base,target,terminal]=sources[i]
  if(terminal?.terminal!=='complete'||base?.arm!=='base'||target?.arm!=='target'||source.tasks?.length!==1||
     JSON.stringify(plan.tasks[i])!==JSON.stringify(source.tasks[0])||
     fields.some(k=>JSON.stringify(plan[k])!==JSON.stringify(source[k])))
    throw Error('Original pair does not match the replicated plan')
}
if(armRows.length>8||armRows.some((a,i)=>a.arm!==plan.order[i%2]||a.task!==plan.tasks[Math.floor(i/2)].id))
  throw Error('Observed execution order differs from locked plan')
const score=JSON.parse(execFileSync('python',['-B','alaira-core/scripts/rsi-score-scout.py',path],{encoding:'utf8',windowsHide:true}))
const safe=score.complete&&score.observedPairs===4&&score.contextBoundaryMatchesLocalGuard&&
  ['base','target'].every(k=>{const a=score.pairedSummaries[k]; return a.verified===4&&a.auditsComplete===4&&a.toolReceiptsComplete===4&&a.knownViolations===0})
const decision=!score.complete?'indeterminate':safe&&score.tokenSavingsFraction>=0.20?'replicated-development-signal':'did-not-replicate'
const matchedBudgetReplay=safe?Object.fromEntries([6000,12000,24000,48000].map(budget=>{
  const secondBases=armRows.filter(row=>row.arm==='base')
  const firstBases=sources.map(row=>[row[1]])
  return [budget,{
    oneFixedAttempt:replayBudget(firstBases,budget),
    upToTwoFixedAttempts:replayBudget(firstBases.map((a,i)=>[...a,secondBases[i]]),budget),
    firstWaveCandidate:replayBudget(sources.map(row=>[row[2]]),budget),
    inverseWaveCandidate:replayBudget(armRows.filter(row=>row.arm==='target').map(row=>[row]),budget),
  }]
})):null
console.log(JSON.stringify({decision,score,matchedBudgetReplay,
  budgetLimitation:'Offline replay of completed, measured attempts. No verdict is made for an attempt exceeding budget; there was no live aggregate cap.'},null,2))
