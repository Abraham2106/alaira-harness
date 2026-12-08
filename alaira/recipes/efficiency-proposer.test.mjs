import {test} from 'node:test'
import assert from 'node:assert/strict'
import {nominateFromDevelopment} from './efficiency-proposer.mjs'
const p={experiment:'development-only-scout',surface:'lean',tasks:[{id:'dev'}],inputBoundaryDigest:'1'.repeat(64)}
const r={task:'dev',arm:'base',status:'pass',cost:{complete:true},policyAudit:{state:'complete',violations:0},
  toolObservation:{incomplete:false,toolCounts:{grep:{outputBytes:8500},read:{calls:27}}}}
const clean=(base=r)=>[p, base,{...base,arm:'target'}, {terminal:'complete'}]
test('emits one prompt-only hypothesis from complete scoped evidence, no task content',()=>{
  const x=nominateFromDevelopment(clean())
  assert.equal(x.surface,'prompt');assert.equal(x.observedTrajectories,2)
  assert.doesNotMatch(JSON.stringify(x), /"dev"/)
})
test('does not mistake violations, interruptions or missing observations for a learning signal',()=>{
  assert.equal(nominateFromDevelopment(clean({...r,policyAudit:{state:'complete',violations:1}})),null)
  assert.equal(nominateFromDevelopment([p,r,{terminal:'interrupted'}]),null)
  assert.equal(nominateFromDevelopment(clean({...r,task:'unplanned'})),null)
  assert.equal(nominateFromDevelopment(clean({...r,toolObservation:null})),null)
})


test('discards numeric strings and incomplete token receipts',()=>{
  const shape={...r.toolObservation,toolCounts:{grep:{outputBytes:'8500'},read:{calls:27}}}
  assert.equal(nominateFromDevelopment(clean({...r,toolObservation:shape})),null)
  assert.equal(nominateFromDevelopment(clean({...r,cost:{complete:false}})),null)
})
