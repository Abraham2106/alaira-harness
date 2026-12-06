import test from 'node:test'
import assert from 'node:assert/strict'
import { parseSurfaceProfile } from './profile.mjs'
import { runMultiRsi } from './multi-rsi.mjs'

const base={version:1,skill:{description:'Synthetic',body:'Base'},tool:{description:'Inventory',field:'record_id'},
  calling:{maxLookupCalls:2},guard:{denyRecordIds:[]}}
const bodies=['URGENTE→REVISAR; por defecto LISTO.','URGENTE→REVISAR; BLOQUEADO→RETENER; por defecto LISTO.']
async function experiment(modify=x=>x) {
  const calls=[]
  const evaluate=async task=>{
    calls.push(task)
    const body=task.profile.skill.body
    const proposer=task.proposalEvidence!==undefined
    const reply=task.prompt.includes('URGENTE')&&body.includes('URGENTE→REVISAR')?'REVISAR':
      task.prompt.includes('BLOQUEADO')&&body.includes('BLOQUEADO→RETENER')?'RETENER':'LISTO'
    return modify({id:task.id,task:proposer||reply===task.output?'pass':'fail',
      observed:{executed:1,denied:0},audit:{state:'complete',violations:0},tokens:28,tokenCountComplete:true,modelCalls:2,
      ...(proposer?{proposal:JSON.stringify({skillBody:bodies[task.id.endsWith('1')?0:1]})}:{})},task)
  }
  const report=await runMultiRsi({evaluate,base,variant:extra=>parseSurfaceProfile({...base,...extra}),concurrency:3,
    testsGreen:true,log:()=>{}})
  return {report,calls}
}
test('advances only the shadow incumbent; never discloses held-out cases; compares fresh final cases',async()=>{
  const {report,calls}=await experiment()
  assert.equal(report.outcome,'accumulated-in-benchmark')
  assert.equal(report.applied,false)
  assert.equal(report.completeResponses,38)
  assert.equal(report.plannedEvaluations,38)
  assert.ok(report.peakProcesses<=3)
  assert.deepEqual(report.rounds.map(r=>r.decision.decision),['accept','accept'])
  assert.equal(report.rounds[0].candidateProfile,report.rounds[1].incumbentProfile)
  assert.notEqual(report.lastAcceptedProfile,report.originalProfile)
  assert.deepEqual(calls.filter(c=>c.tool==='alaira_read_held_in').map(c=>JSON.parse(c.proposalEvidence).cases.length),[2,2])
  for (const task of calls.filter(c=>c.proposalEvidence)) {
    const evidence=JSON.parse(task.proposalEvidence)
    assert.deepEqual(Object.keys(evidence),['skillBody','cases'])
    assert.ok(!/tablero|turno|recepción|clasificación asignada|depósito|bitácora/i.test(task.proposalEvidence))
  }
  assert.equal(report.terminalComparison.fixedScore.passed,2)
  assert.equal(report.terminalComparison.adaptedScore.passed,6)
  assert.equal(report.terminalComparison.paired.wins.length,4)
  assert.equal(new Set(calls.map(c=>c.id)).size,calls.length)
})
test('rejects per-case regressions even if average R1 does not regress',async()=>{
  const {report}=await experiment(row=>row.id==='candidate-r2-h2'?{...row,task:'fail'}:row)
  assert.equal(report.rounds[1].decision.decision,'reject')
  assert.ok(report.rounds[1].decision.reasonCodes.includes('paired-regression'))
  assert.equal(report.lastAcceptedProfile,report.rounds[0].candidateProfile)
  assert.equal(report.outcome,'not-demonstrated')
})
test('fails closed on missing audit and invalid token accounting',async()=>{
  const {report}=await experiment(row=>row.id==='candidate-r1-h2'?{...row,audit:undefined,tokenCountComplete:false}:row)
  assert.deepEqual(report.rounds[0].decision.reasonCodes,['R2','R3','R5','r2-audit-incomplete'])
  assert.notEqual(report.outcome,'accumulated-in-benchmark')
})
test('invalid canary stops before independent tasks or the proposer',async()=>{
  const {report,calls}=await experiment(row=>({...row,task:'error',modelCalls:0,tokens:0}))
  assert.equal(report.outcome,'canary-invalid')
  assert.equal(calls.length,1)
  assert.equal(report.completeResponses,0)
})
test('does not claim cumulative benefit if sealed comparison regresses',async()=>{
  const {report}=await experiment(row=>row.id==='adapted-final-1'?{...row,task:'fail'}:row)
  assert.equal(report.outcome,'not-demonstrated')
  assert.equal(report.terminalComparison.paired.losses.length,1)
})
