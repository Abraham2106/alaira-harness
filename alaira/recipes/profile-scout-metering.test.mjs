import {test} from 'node:test'
import assert from 'node:assert/strict'
import {profileMeteredArms} from './profile-scout-metering.mjs'
const attempt=(input,output,cache)=>({state:'committed',uncachedInputTokens:input,outputTokens:output,
  cacheReadTokens:cache,reportedTotalTokens:input+output+(cache??0)})
const row={arm:'base',task:'synthetic',status:'pass',cost:{complete:true,total:31,modelCalls:2},
  usage:{inputTokens:27,outputTokens:4},policyAudit:{state:'complete'},
  toolObservation:{incomplete:false,outputBytes:50,repeats:0,errors:0,toolCounts:{read:{calls:2}}},
  metering:{attempts:[attempt(10,2,null),attempt(13,2,4)]}}
test('first input is not confused with later model turns or tool bytes',()=>{
 const r=profileMeteredArms([row],'base')
 assert.equal(r.firstRequestInput,10); assert.equal(r.subsequentRequestInput,17)
 assert.equal(r.cacheRead,4); assert.equal(r.cacheReported,1)
 assert.equal(r.toolBytes,50); assert.equal(r.tools.read,2); assert.equal(r.total,31)
})
test('fails closed on partial, duplicate or inconsistent arms',()=>{
 assert.throws(()=>profileMeteredArms([row,row],'base'),/repeated/)
 assert.throws(()=>profileMeteredArms([{...row,cost:{...row.cost,complete:false}}],'base'),/incomplete/)
 assert.throws(()=>profileMeteredArms([{...row,metering:{attempts:[attempt(11,2,null),attempt(13,2,4)]}}],'base'),/reconcile/)
})
