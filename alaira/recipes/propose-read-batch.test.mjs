import {test} from 'node:test'
import assert from 'node:assert/strict'
import {proposeBoundedReadBatch} from './propose-read-batch.mjs'
const base={arm:'base',verified:4,tasks:4,tools:{read:72},input:47942,modelCalls:19,
  firstRequestInput:5826,subsequentRequestInput:42116,toolFailures:0,toolRepeats:0}
const profile=(observations=base)=>({schemaVersion:1,scope:'four-approved-development-fixtures',traits:[observations,{arm:'target'}]})
test('uses numeric development observations to nominate one inactive prompt-only candidate',()=>{
  const c=proposeBoundedReadBatch(profile())
  assert.equal(c.surface,'prompt'); assert.equal(c.stage,'unmeasured-development-hypothesis')
  assert.equal(c.parameters.maxIndependentReadsPerTurn,6); assert.equal(c.promotion,false)
})
test('does not propose on poor coverage, incompatible tools or invalid profile metering',()=>{
  assert.equal(proposeBoundedReadBatch(profile({...base,toolFailures:1})),null)
  assert.equal(proposeBoundedReadBatch(profile({...base,verified:3})),null)
  assert.equal(proposeBoundedReadBatch(profile({...base,input:0})),null)
  assert.equal(proposeBoundedReadBatch({...profile(),scope:'held-out'}),null)
})
