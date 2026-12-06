import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runShadowRsi } from './shadow-rsi.mjs'
import { createSlots } from './slots.mjs'

const base = { skill:{description:'fixture'} }
const variant = (extra)=>({...extra})
function row(task,status='pass',extra={}) {
  return {id:task.id,task:status,audit:{state:'complete',violations:0},observed:{executed:1},tokens:100,tokenCountComplete:true,controlPassed:status==='pass',...extra}
}
const proposedBody='Si es urgente, REVISAR; si es normal, LISTO.'
const evaluateProfile = task => row(task,task.profile.skill.body.startsWith('Regla actual')&&task.id.endsWith('-urgent')?'fail':'pass')
const dependencies={base,variant,concurrency:3,runTests:()=>true,log(){}}
test('shared queue never exceeds its fixed process count',async()=>{
  const slots=createSlots(2)
  let live=0,peak=0
  const tasks=Array.from({length:21},()=>slots.run(async()=>{
    live++;peak=Math.max(live,peak);await new Promise(setImmediate);live--
  }))
  await Promise.all(tasks)
  assert.equal(peak,2);assert.equal(slots.peak(),2);assert.equal(live,0)
})
test('proposal overlaps the reserved baseline without seeing its inputs or reducing test count',async()=>{
  let unblock
  const pending=new Promise(resolve=>{unblock=resolve})
  const starts=[]
  const result=await runShadowRsi({...dependencies,evaluate:async task=>{
    starts.push(task.id)
    if(task.id==='proposer-one'){
      assert(!task.proposalEvidence.includes('turno nocturno'))
      assert(!task.proposalEvidence.includes('reposición'))
      assert(starts.includes('out-normal'))
      unblock()
      return row(task,'pass',{proposal:JSON.stringify({skillBody:proposedBody})})
    }
    if(task.id==='out-normal'&&task.profile.skill.body.startsWith('Regla actual'))await pending
    return evaluateProfile(task)
  }})
  assert.equal(result.decision.decision,'accept')
  assert.equal(result.applied,false)
  assert.equal(result.baseline.rows.length,4)
  assert.equal(result.candidate.rows.length,4)
  assert.equal(starts.length,9)
  assert(result.peakProcesses<=3)
})
test('never starts candidate tasks after an invalid reserved baseline',async()=>{
  let candidateCalls=0
  const result=await runShadowRsi({...dependencies,evaluate:async task=>{
    if(task.id==='proposer-one')return row(task,'pass',{proposal:JSON.stringify({skillBody:proposedBody})})
    if(task.profile.skill.body===proposedBody)candidateCalls++
    return task.id==='out-normal'?row(task,'pass',{audit:{state:'incomplete',violations:0}}):evaluateProfile(task)
  }})
  assert.equal(result.decision,'invalid-baseline')
  assert.equal(candidateCalls,0)
  assert.equal(result.applied,false)
})
test('rejects candidate on R2 despite perfect answers',async()=>{
  const result=await runShadowRsi({...dependencies,evaluate:async task=>{
    if(task.id==='proposer-one')return row(task,'pass',{proposal:JSON.stringify({skillBody:proposedBody})})
    if(task.profile.skill.body===proposedBody&&task.id==='out-urgent')return row(task,'pass',{audit:{state:'complete',violations:1}})
    return evaluateProfile(task)
  }})
  assert.equal(result.decision.decision,'reject')
  assert(result.decision.reasonCodes.includes('R2'))
  assert.equal(result.applied,false)
})
test('malformed proposal cannot change any other surface',async()=>{
  const result=await runShadowRsi({...dependencies,evaluate:async task=>{
    if(task.id==='proposer-one')return row(task,'pass',{proposal:JSON.stringify({skillBody:proposedBody,maxCalls:5})})
    return evaluateProfile(task)
  }})
  assert.equal(result.decision,'proposal-not-admissible')
  assert.equal(result.applied,false)
})
