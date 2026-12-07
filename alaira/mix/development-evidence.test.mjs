import { test } from 'node:test'
import assert from 'node:assert/strict'
import { projectDevelopmentEvidence } from './development-evidence.mjs'
const make = () => ({phase:'baseline-held-in-only',officialVerdict:null,tasksExpected:12,completed:12,usage:{requestsWithoutSettlement:0},tasks:
  Array.from({length:12},(_,i)=>({id:'dev-'+i,state:i<2?'fail':'pass',auditViolations:i===0?1:0,accountingMatched:true,unsettledRequests:0,settled:320,
    providerResponses:3,fixtureContents:'unshared-synthetic-content'}))})
test('waits for settled complete coverage and excludes audited violations and raw fixture text',()=>{
  const report=make()
  const done=projectDevelopmentEvidence(report)
  assert.equal(done.status,'local-diagnostic-ready')
  assert.deepEqual(done.eligibleNaturalFailures,[{id:'dev-1',confirmedTokens:320,providerResponses:3}])
  assert.deepEqual(done.auditProblems,[{id:'dev-0',violations:1}])
  assert.equal(done.externalProposerAuthorized,false)
  assert.doesNotMatch(JSON.stringify(done),/unshared-synthetic-content/)
  report.usage.requestsWithoutSettlement=1
  const pending=projectDevelopmentEvidence(report)
  assert.equal(pending.status,'waiting-for-complete-baseline')
  assert.deepEqual(pending.eligibleNaturalFailures,[])
  assert.equal(pending.blockers.requestsWithoutSettlement,1)
})
test('reports a daily pause separately and does not trust aggregate coverage over the receipts',()=>{
  const report=make()
  report.tasks[11]={id:'dev-11',state:'pending',rateLimit:'daily',unsettledRequests:1}
  const out=projectDevelopmentEvidence(report)
  assert.equal(out.status,'waiting-for-complete-baseline')
  assert.deepEqual(out.eligibleNaturalFailures,[])
  assert.deepEqual(out.blockers.pending,[{id:'dev-11',rateLimit:'daily',unsettledRequests:1}])
})
test('never consumes held-out or duplicate rows as development',()=>{
  assert.throws(()=>projectDevelopmentEvidence({...make(),phase:'held-out'}))
  const report=make(); report.tasks[1]=report.tasks[0]
  assert.throws(()=>projectDevelopmentEvidence(report))
})
