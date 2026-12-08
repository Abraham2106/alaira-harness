import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

const sum = (rows, field) => {
  const values = rows.map(row=>row[field])
  if (values.some(x=>x!=null && !(Number.isSafeInteger(x) && x>=0))) throw Error('Invalid metering')
  return values.every(x=>x==null) ? null : values.reduce((n,x)=>n+(x??0),0)
}
export function profileInterrupted(plan, arm, obs) {
  if (!plan || !arm || !obs || arm.status!=='infra' || arm.cost?.complete!==false ||
      !Array.isArray(arm.metering?.attempts) || !Number.isSafeInteger(plan.requestGapMs) || plan.requestGapMs<0)
    throw Error('Expected a paced or unpaced interrupted single-arm receipt')
  const attempts=arm.metering.attempts.filter(a=>a.state==='committed')
  const first=attempts[0], last=attempts.at(-1)
  const toolCalls=attempts.filter(a=>a.finishReason==='tool-calls').length
  const reported=sum(attempts,'reportedTotalTokens')
  return {
    status:'interrupted-not-comparable',
    reason:['timeout','rate-limit','generation-limit','context-boundary'].includes(arm.category)?arm.category:'other',
    modelCalls:arm.cost.modelCalls, committedAttempts:attempts.length, toolCallingAttempts:toolCalls,
    costLowerBound:arm.cost.total, meteredReported:reported,
    uncachedInput:sum(attempts,'uncachedInputTokens'), cacheRead:sum(attempts,'cacheReadTokens'),
    cacheWrite:sum(attempts,'cacheWriteTokens'), output:sum(attempts,'outputTokens'),
    firstReported:first?.reportedTotalTokens??null, lastReported:last?.reportedTotalTokens??null,
    wallMs:arm.wallMs, configuredGapMs:plan.requestGapMs,
    nominalBetweenCommittedCallsMs:Math.max(0,attempts.length-1)*plan.requestGapMs,
    // Nominal schedule only. Tool execution and other overhead can overlap the pacing interval.
    toolCalls:obs.calls, toolErrors:obs.errors, repeatedCalls:obs.repeats,
    toolResultWorkMs:sum(['read','glob','grep','other'].map(k=>obs.toolCounts?.[k]??{}),'wallMs'),
    errorsBySurface:Object.fromEntries(['read','glob','grep','other'].map(k=>[k,obs.toolCounts?.[k]?.errors??0])),
    absoluteReadErrors:obs.failedReadPathForms?.absolute??null,
    rateLimitCount:obs.providerFailures?.RATE_LIMIT??0,
    verifiedTask:null,
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const dir=process.argv[2]
  if (!dir) throw Error('Provide the local run directory')
  const read=name=>readFileSync(join(dir,name),'utf8').trim().split(/\r?\n/).map(row=>JSON.parse(row))
  const [plan,arm,terminal,...extra]=read('receipts.jsonl')
  const [obs,...extraObs]=read('observations.jsonl')
  if (extra.length || extraObs.length || terminal?.terminal!=='interrupted') throw Error('Ambiguous interrupted run; do not join rows by guesswork')
  console.log(JSON.stringify(profileInterrupted(plan,arm,obs),null,2))
}
