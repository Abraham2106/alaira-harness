import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profileScout } from './recipe-scout.mjs'
const p={experiment:'development-only-scout',route:{model:'fixture'},inputBoundaryDigest:'1'.repeat(64),tasks:[{id:'held-in-1'}]}
const base={arm:'base',task:'held-in-1',status:'pass',cost:{complete:true,modelCalls:3,total:100},
  usage:{inputTokens:95,outputTokens:5},policyAudit:{state:'complete',violations:0},wallMs:12}
const done={terminal:'complete'}
test('profiles the baseline only and does not invent absent telemetry',()=>{
  const r=profileScout([p,base,{...base,arm:'target',status:'fail',usage:{inputTokens:20}},done])
  assert.equal(r.profile.metrics.inputTokens,95)
  assert.equal(r.profile.metrics.verified,1)
  assert.equal(r.telemetry.toolErrors,null)
})
test('refuses an interrupted run, an unexpected task or a duplicate baseline',()=>{
  assert.throws(()=>profileScout([p,base,{terminal:'interrupted'}]))
  assert.throws(()=>profileScout([{...p,inputBoundaryDigest:undefined},base,done]))
  assert.throws(()=>profileScout([p,{...base,task:'other'},done]))
  assert.throws(()=>profileScout([p,base,base,done]))
})
test('preserves a true floor as a measured zero denominator',()=>{
  assert.equal(profileScout([p,{...base,status:'fail'},done]).profile.metrics.verified,0)
})
