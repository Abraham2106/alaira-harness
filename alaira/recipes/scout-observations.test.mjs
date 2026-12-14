import { test } from 'node:test'
import assert from 'node:assert/strict'
import { observeTurn } from '../eficiencia/host/observer.mjs'
const emitCall = (fold, callId, name='grep') => fold.observe({type:'tool/call',data:{name,callId,arguments:'{"pattern":"redacted"}'}},10)
const emitResult = (fold, toolCallId, isError=false) => fold.observe({type:'tool/result',data:{
  message:{toolCallId,isError,content:[{type:'text',text:'á'}]},error:{code:'UNKNOWN_TOOL',reason:'redacted'}}},35)

test('reports tool usage, repeats, result errors and observed duration without retaining payloads', () => {
  const fold = observeTurn()
  emitCall(fold,'a'); emitResult(fold,'a')
  emitCall(fold,'b'); emitResult(fold,'b',true)
  const s=fold.summary()
  assert.equal(s.calls, 2); assert.equal(s.results, 2); assert.equal(s.repeats, 1)
  assert.equal(s.errors, 1); assert.equal(s.outputBytes, 4); assert.equal(s.incomplete,false)
  assert.equal(s.toolCounts.grep.wallMs,50)
  assert.equal(s.toolCounts.grep.errorKinds.UNKNOWN_TOOL,1)
  assert.doesNotMatch(JSON.stringify(s),/redacted|pattern|á/)
})
test('unknown tool names are not copied; unmatched events signal incomplete telemetry', () => {
  const fold = observeTurn()
  emitCall(fold,'a','private-name-123')
  emitResult(fold,'missing')
  const s=fold.summary()
  assert.equal(s.incomplete,true)
  assert.equal(s.unmatchedResults,1)
  assert.equal(s.toolCounts.other.calls,1)
  assert.doesNotMatch(JSON.stringify(s),/private-name-123/)
})
test('interleaved compaction and retry events keep independent counters', () => {
  const fold = observeTurn()
  fold.observe({type:'compaction/prune',data:{}},1)
  fold.observe({type:'llm/retry-started',data:{}},2)
  assert.equal(fold.summary().compactions,1)
  assert.equal(fold.summary().retryEvents,1)
})


test('counts only the path form for failed READs, not the path itself', () => {
  const fold = observeTurn()
  fold.observe({type:'tool/call',data:{name:'read',callId:'r',arguments:JSON.stringify({file_path:'C:/fictional/records.txt'})}},10)
  emitResult(fold,'r',true)
  assert.equal(fold.summary().failedReadPathForms.absolute,1)
  assert.doesNotMatch(JSON.stringify(fold.summary()),/fictional/)
})

test('provider failure is a finite category, never its raw text or unknown code', () => {
  const fold = observeTurn()
  for (const code of ['RATE_LIMIT','hypothetical-secret-code']) fold.observe({type:'assistant/attempt',data:{
    stream:[{type:'chunk',chunk:{type:'finish',reason:{kind:'error',failure:{code,message:'hypothetical-private-body'}}}}],
  }},24)
  assert.deepEqual(fold.summary().providerFailures,{RATE_LIMIT:1,other:1})
  assert.doesNotMatch(JSON.stringify(fold.summary()),/hypothetical/)
})
