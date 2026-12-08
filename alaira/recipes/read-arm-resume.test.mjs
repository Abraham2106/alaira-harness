import {test} from 'node:test'
import assert from 'node:assert/strict'
import {selectRetainedArm} from './read-arm-resume.mjs'
const plan={surface:'read-label',tasks:[{id:'dev',digest:'d'}],arms:{base:'b',target:'t'},
  policy:'frozen',requestGapMs:8000,paceDigest:'p',inputBoundaryDigest:'guard',readLabelDigest:'label',
  observerDigest:'obs',taskDeadlineMs:240000,completionLimitPerGeneration:4096}
const route={model:'fixture'}
const base={arm:'base',task:'dev',status:'pass',cost:{complete:true,total:12,modelCalls:2},
  usage:{inputTokens:10,outputTokens:2},policyAudit:{state:'complete',violations:0}}
const target={arm:'target',task:'dev',status:'infra',providerFailures:{RATE_LIMIT:1}}
const ledger=(b=base,t=target)=>[{...plan,experiment:'development-only-scout',route},b,t,{terminal:'interrupted'}]
test('keeps a complete arm and names only the pending one',()=>assert.deepEqual(selectRetainedArm(ledger(),plan,route),{receipt:base,pending:'target'}))
test('refuses drift, partial receipts, duplicate arms and untyped failures',()=>{
 for(const [l,p] of [[ledger(),{...plan,requestGapMs:6000}],[ledger({...base,cost:{...base.cost,complete:false}}),plan],
 [ledger(base,{...target,arm:'base'}),plan],[ledger(base,{...target,providerFailures:{}}),plan]])
  assert.throws(()=>selectRetainedArm(l,p,route))
})
