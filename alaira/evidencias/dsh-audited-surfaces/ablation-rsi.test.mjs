import assert from 'node:assert/strict'
import test from 'node:test'
import { protocol, runRsiAblation } from './ablation-rsi.mjs'
import { parseSurfaceProfile } from './profile.mjs'

const base={version:1,skill:{description:'Sintético',body:'Base'},tool:{description:'Lectura',field:'record_id'},
  calling:{maxLookupCalls:2},guard:{denyRecordIds:[]}}
const first='Biblioteca ATRASADO→AVISAR; Soporte DUPLICADO→UNIR; si no ARCHIVAR.'
const all='Biblioteca ATRASADO→AVISAR, RESERVADO→APARTAR; Soporte DUPLICADO→UNIR, ESCALADO→DERIVAR; si no ARCHIVAR.'
async function testRun(transform=x=>x) {
  const calls=[]
  const evaluate=async task=>{
    calls.push(task)
    const proposer=task.proposalEvidence!==undefined
    const body=task.profile.skill.body
    const plan=protocol.rounds.flat().concat(protocol.final).find(row=>task.id.endsWith(row.id))
    const pass=proposer || plan.expected==='ARCHIVAR' || body.includes(plan.expected)
    return transform({id:task.id,task:pass?'pass':'fail',observed:{executed:1,denied:0},audit:{state:'complete',violations:0},
      tokens:30,tokenCountComplete:true,modelCalls:2,...(proposer?{
        proposal:JSON.stringify({skillBody:task.id==='proposal-r1'?first:all})}:{})},task)
  }
  const report=await runRsiAblation({evaluate,base,variant:extra=>parseSurfaceProfile({...base,...extra}),concurrency:3,testsGreen:true,log:()=>{}})
  return {report,calls}
}
test('gives both policies the same examples and generation cap without leaking final cases',async()=>{
  const {report,calls}=await testRun()
  assert.equal(report.outcome,'tie')
  assert.equal(report.responses,43)
  assert.equal(report.planned,43)
  assert.equal(report.applied,false)
  assert.deepEqual(report.generationCap,{single:8192,twoRounds:8192})
  assert.deepEqual(report.rounds.map(r=>r.decision.decision),['accept','accept'])
  assert.deepEqual([report.comparison.fixed.passed,report.comparison.single.passed,report.comparison.staged.passed],[4,8,8])
  const get=id=>calls.find(c=>c.id===id)
  const reveal=id=>JSON.parse(get(id).proposalEvidence).cases
  assert.deepEqual(reveal('proposal-single'),[...reveal('proposal-r1'),...reveal('proposal-r2')])
  assert.equal(get('proposal-single').maxTokens,get('proposal-r1').maxTokens+get('proposal-r2').maxTokens)
  assert.equal(get('proposal-single').profile.skill.body,get('proposal-r1').profile.skill.body)
  assert.equal(get('proposal-r2').profile.skill.body,first)
  assert.equal(report.rounds[0].candidateProfile,report.rounds[1].priorProfile)
  const proposalText=calls.filter(c=>c.proposalEvidence).map(c=>c.proposalEvidence).join(' ')
  for(const p of [...protocol.final,...protocol.rounds.flat().filter(r=>r.partition==='heldOut')]) assert.ok(!proposalText.includes(p.condition))
  assert.equal(new Set(calls.map(c=>c.id)).size,calls.length)
})
test('reports either direction or mixed outcomes and enforces measured final cost',async()=>{
  assert.equal((await testRun(r=>r.id==='single-lib-final-1'?{...r,task:'fail'}:r)).report.outcome,'two-rounds-win')
  assert.equal((await testRun(r=>r.id==='staged-sup-final-1'?{...r,task:'fail'}:r)).report.outcome,'single-wins')
  assert.equal((await testRun(r=>['single-lib-final-1','staged-sup-final-1'].includes(r.id)?{...r,task:'fail'}:r)).report.outcome,'mixed')
  assert.equal((await testRun(r=>r.id==='single-lib-final-1'?{...r,tokens:60}:r)).report.outcome,'final-cost-over-budget')
})
test('rejects final missing audit, refuses a proposer with additional model calls',async()=>{
  assert.equal((await testRun(r=>r.id==='staged-sup-final-1'?{...r,audit:undefined}:r)).report.outcome,'invalid-final')
  const {report,calls}=await testRun(r=>r.id==='proposal-single'?{...r,modelCalls:3}:r)
  assert.equal(report.outcome,'invalid-proposer')
  assert.ok(calls.every(c=>!c.id.includes('-final-')))
})
