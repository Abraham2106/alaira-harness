/** Meter complete arms of local, approved development receipts without exposing payloads. */
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const numeric=x=>Number.isSafeInteger(x)&&x>=0
const sum=(rows,k)=>rows.reduce((n,a)=>n+(a[k]??0),0)
export function profileMeteredArms(rows, arm) {
  if(!['base','target'].includes(arm)||rows.length===0) throw Error('Expected at least one complete development arm')
  const ids=new Set()
  let input=0, output=0, total=0, firstRequestInput=0, modelCalls=0, toolBytes=0, toolRepeats=0, toolFailures=0
  let cacheRead=0, cacheReported=0
  const tools={read:0,glob:0,grep:0,other:0}
  for(const r of rows){
    if(r.arm!==arm||ids.has(r.task)||!['pass','fail'].includes(r.status)||!r.cost?.complete||
      r.policyAudit?.state!=='complete'||r.toolObservation?.incomplete!==false) throw Error('Arm is incomplete or repeated')
    ids.add(r.task)
    const {inputTokens,outputTokens}=r.usage??{}
    const {modelCalls:c,total:t}=r.cost
    const {outputBytes:bytes,repeats,errors,toolCounts}=r.toolObservation
    const attempts=r.metering?.attempts
    if(![inputTokens,outputTokens,c,t,bytes,repeats,errors].every(numeric)||inputTokens+outputTokens!==t||
      !Array.isArray(attempts)||attempts.length!==c||!attempts.length||attempts.some(a=>a.state!=='committed'||
        !numeric(a.uncachedInputTokens)||!numeric(a.outputTokens)||!numeric(a.reportedTotalTokens)||
        [a.cacheReadTokens,a.cacheWriteTokens].some(x=>x!=null&&!numeric(x)))) throw Error('Unreconciled metering')
    if(sum(attempts,'reportedTotalTokens')!==t||sum(attempts,'outputTokens')!==outputTokens||
      sum(attempts,'uncachedInputTokens')+sum(attempts,'cacheReadTokens')+sum(attempts,'cacheWriteTokens')!==inputTokens)
      throw Error('Usage splits do not reconcile')
    input+=inputTokens; output+=outputTokens; total+=t; modelCalls+=c; toolBytes+=bytes; toolRepeats+=repeats; toolFailures+=errors
    cacheRead+=sum(attempts,'cacheReadTokens'); cacheReported+=attempts.filter(a=>numeric(a.cacheReadTokens)).length
    const a=attempts[0]
    firstRequestInput+=a.uncachedInputTokens+(a.cacheReadTokens??0)+(a.cacheWriteTokens??0)
    for(const k of Object.keys(tools)){
      const calls=toolCounts?.[k]?.calls??0
      if(!numeric(calls)) throw Error('Invalid tool count')
      tools[k]+=calls
    }
  }
  return {arm,tasks:ids.size,verified:rows.filter(r=>r.status==='pass').length,input,output,total,modelCalls,
    firstRequestInput,subsequentRequestInput:input-firstRequestInput,cacheRead:cacheReported?cacheRead:null,cacheReported,
    toolBytes,toolRepeats,toolFailures,tools,
    limitation:'First input includes task and tool schemas; subsequent input is not category-attributed. Tool output bytes are not tokens.'}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const files=process.argv.slice(2)
  if(!files.length)throw Error('Provide development receipt paths')
  let route
  const rows=files.flatMap(file=>{
    const [plan,...log]=readFileSync(file,'utf8').trim().split(/\r?\n/).map(JSON.parse)
    if(plan.experiment!=='development-only-scout'||plan.surface!=='read-label'||log.at(-1)?.terminal!=='complete'||
      (route&&JSON.stringify(route)!==JSON.stringify(plan.route)))throw Error('Use complete same-route READ developer receipts')
    route=plan.route
    return log.filter(x=>x.arm)
  })
  console.log(JSON.stringify(['base','target'].map(arm=>profileMeteredArms(rows.filter(r=>r.arm===arm),arm)),null,2))
}
