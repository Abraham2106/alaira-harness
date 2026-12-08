/** Pure manifest for resuming the inverse-order experiment after a typed provider limit. */
const fields=['version','surface','inputBoundaryDigest','success','policy','tasks','arms',
  'completionLimitPerGeneration','taskDeadlineMs','requestGapMs','paceDigest','observerDigest',
  'surfaceDigest','readLabelDigest','learned','replication','order']
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
export function reverseResumePlan(previous, expected, route, time) {
  return resumePlan(previous,expected,route,time,'read-label')
}
export function readBatchResumePlan(previous, expected, route, time) {
  return resumePlan(previous,expected,route,time,'read-batch')
}
function resumePlan(previous, expected, route, {failureMs,nowMs,retryNotBeforeMs=failureMs}, surface) {
  const [old,...rest]=previous
  const variantKeys=surface==='read-label'?fields:[...fields.filter(k=>!['readLabelDigest','replication','order'].includes(k)),'readBatch']
  if(old?.experiment!=='development-only-scout'||old.surface!==surface||old.tasks?.length!==4||
    (surface==='read-label'&&(old.replication!=='reverse-order-all-four'||old.order?.join(',')!=='target,base'))||
    (surface==='read-batch'&&old.readBatch?.stage!=='unmeasured-development-hypothesis')||
    old.requestGapMs!==8000||rest.at(-1)?.terminal!=='interrupted'||
    !variantKeys.every(k=>old[k]!==undefined&&same(old[k],expected?.[k]))||!same(old.route,route))
    throw Error('Frozen paced plan mismatch')
  const failure=rest.at(-2)
  if(failure?.status!=='infra'||failure.category!=='rate-limit'||!(failure.providerFailures?.RATE_LIMIT>0))
    throw Error('No typed RATE_LIMIT, not eligible for automatic retry')
  if(![failureMs,nowMs,retryNotBeforeMs].every(Number.isSafeInteger)||failureMs<0||nowMs<failureMs)
    throw Error('Invalid cooldown ticks')
  const notBeforeMs=Math.max(failureMs+900000,retryNotBeforeMs)
  const all=old.tasks.flatMap(({id},i)=>(surface==='read-label'?old.order:i%2===0?['base','target']:['target','base']).map(arm=>({task:id,arm})))
  const retained=rest.slice(0,-2)
  if(retained.length>=all.length) throw Error('No missing arm')
  for(const [i,row] of [...retained,failure].entries()){
    if(row?.task!==all[i].task||row?.arm!==all[i].arm) throw Error('Out-of-order or duplicated arm')
    if(i===retained.length) continue
    if(!['pass','fail'].includes(row.status)||row.cost?.complete!==true||row.policyAudit?.state!=='complete'||
      !Number.isSafeInteger(row.cost.total)||row.cost.total<0||!Number.isSafeInteger(row.cost.modelCalls)||
      !Number.isSafeInteger(row.policyAudit.violations)||!Number.isSafeInteger(row.usage?.inputTokens)||
      !Number.isSafeInteger(row.usage?.outputTokens)||row.usage.inputTokens+row.usage.outputTokens!==row.cost.total||
      row.toolObservation?.incomplete!==false)
      throw Error('Cannot reuse unsettled evidence')
  }
  return {ready:nowMs>=notBeforeMs,notBeforeMs,retained:structuredClone(retained),pending:all.slice(retained.length)}
}
