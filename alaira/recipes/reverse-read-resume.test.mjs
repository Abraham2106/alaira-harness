import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reverseResumePlan,readBatchResumePlan} from './reverse-read-resume.mjs'
const route={model:'model'}
const plan={experiment:'development-only-scout',version:1,surface:'read-label',inputBoundaryDigest:'i',
  success:'s',policy:'p',tasks:['a','b','c','d'].map(id=>({id})),arms:{base:'a',target:'b'},
  completionLimitPerGeneration:4096,taskDeadlineMs:240000,requestGapMs:8000,paceDigest:'x',
  observerDigest:'y',surfaceDigest:'z',readLabelDigest:'j',learned:{surface:'x'},
  replication:'reverse-order-all-four',order:['target','base'],route}
const accepted={task:'a',arm:'target',status:'pass',cost:{complete:true,total:20,modelCalls:2},
  policyAudit:{state:'complete',violations:0},usage:{inputTokens:19,outputTokens:1},toolObservation:{incomplete:false}}
const failure={task:'a',arm:'base',status:'infra',category:'rate-limit',providerFailures:{RATE_LIMIT:1}}
const interrupted={terminal:'interrupted'}
const times={failureMs:1000,nowMs:901000}
test('resumes only the missing suffix and holds longer when the provider asks',()=>{
  const rows=[plan,accepted,failure,interrupted]
  assert.equal(reverseResumePlan(rows,plan,route,{...times,nowMs:900999}).ready,false)
  assert.equal(reverseResumePlan(rows,plan,route,{...times,retryNotBeforeMs:901001}).ready,false)
  const ready=reverseResumePlan(rows,plan,route,times)
  assert.equal(ready.ready,true)
  assert.deepEqual(ready.pending[0],{task:'a',arm:'base'})
  assert.equal(ready.pending.length,7)
  ready.retained[0].usage.inputTokens=0
  assert.equal(accepted.usage.inputTokens,19)
})
test('refuses timeout, unverifiable receipts, reorder and plan drift',()=>{
  const run=(saved,failed,expected=plan)=>reverseResumePlan([plan,saved,failed,interrupted],expected,route,times)
  assert.throws(()=>run(accepted,{...failure,category:'timeout'}),/typed RATE_LIMIT/)
  assert.throws(()=>run({...accepted,usage:{inputTokens:19}},failure),/unsettled/)
  assert.throws(()=>run(accepted,{...failure,task:'b'}),/out-of-order/i)
  assert.throws(()=>run(accepted,failure,{...plan,requestGapMs:7000}),/mismatch/)
})

test('resumes the independent READ batch arm in its own alternating order',()=>{
  const batch={...plan,surface:'read-batch',readBatch:{stage:'unmeasured-development-hypothesis'}}
  const rows=[batch,{...accepted,arm:'base'},{...failure,arm:'target'},interrupted]
  const next=readBatchResumePlan(rows,batch,route,times)
  assert.deepEqual(next.pending.slice(0,3),[{task:'a',arm:'target'},{task:'b',arm:'target'},{task:'b',arm:'base'}])
  assert.throws(()=>readBatchResumePlan(rows,{...batch,readBatch:{...batch.readBatch,surface:'changed'}},route,times),/mismatch/)
})
