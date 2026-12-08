import {test} from 'node:test'
import assert from 'node:assert/strict'
import {replayBudget} from './replay-read-budget.mjs'
const row=(status,total,violations=0)=>({status,cost:{total,complete:true},policyAudit:{state:'complete',violations}})
test('only retries a failed observation if enough matched budget remains',()=>{
 const outcomes=[[row('fail',3),row('pass',4)],[row('pass',2),row('pass',2)],[row('fail',5),row('pass',4)]]
 assert.deepEqual(replayBudget(outcomes,7),{verified:2,cleanVerified:2,censored:1,observedCostAccepted:14,attemptsConsidered:5})
})
test('never hides a violation or accepts a truncated observation as a pass',()=>{
 assert.equal(replayBudget([[row('pass',9)]],8).verified,0)
 assert.equal(replayBudget([[row('fail',2,1),row('pass',3)]],8).cleanVerified,0)
 assert.throws(()=>replayBudget([[{status:'pass',cost:{complete:false,total:1}}]],8),/fully metered/)
})
