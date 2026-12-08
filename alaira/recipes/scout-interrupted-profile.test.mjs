import {test} from 'node:test'
import assert from 'node:assert/strict'
import {profileInterrupted} from './scout-interrupted-profile.mjs'

const step={state:'committed',finishReason:'tool-calls',reportedTotalTokens:30,uncachedInputTokens:15,cacheReadTokens:10,outputTokens:5,generationId:'not exported'}
const plan={requestGapMs:8000}
const arm={status:'infra',category:'timeout',cost:{complete:false,modelCalls:2,total:60},metering:{attempts:[step,step]},wallMs:25000}
const obs={calls:2,errors:2,repeats:1,toolCounts:{read:{errors:2,wallMs:20}},failedReadPathForms:{absolute:2}}
test('reports partial cost, separate cache and tool-error signals, never a verdict',()=>{
  const report=profileInterrupted(plan,arm,obs)
  assert.equal(report.verifiedTask,null)
  assert.equal(report.nominalBetweenCommittedCallsMs,8000)
  assert.equal(report.costLowerBound,60)
  assert.equal(report.output,10)
  assert.equal(report.cacheRead,20)
  assert.equal(report.cacheWrite,null)
  assert.equal(report.toolErrors,2)
  assert.equal(report.rateLimitCount,0)
  assert.doesNotMatch(JSON.stringify(report),/not exported/)
})
test('rejects a completed arm and invalid usage rather than calling them partial',()=>{
  assert.throws(()=>profileInterrupted(plan,{...arm,status:'pass'},obs),/interrupted/)
  assert.throws(()=>profileInterrupted(plan,{...arm,metering:{attempts:[{...step,outputTokens:-1}]}},obs),/metering/)
})
