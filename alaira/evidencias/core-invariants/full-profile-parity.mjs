import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const dir=process.argv[2]
const allowed = ['id','task','observed','schemaFieldsWitnessed','audit','modelCalls','tokens','tokenCountComplete','controlPassed']
function load(n){
  const receipt=JSON.parse(readFileSync(join(dir,`slots-${n}.json`),'utf8'))
  const suite=receipt.multiRsi
  assert.equal(receipt.summary.concurrency,n)
  assert.equal(receipt.summary.compileCache,false)
  assert.equal(suite.plannedEvaluations,38)
  assert.equal(suite.completeResponses,38)
  assert.equal(suite.attempted,38)
  assert.equal(suite.fixtureResponses,38)
  assert.equal(suite.realResponses,0)
  assert.equal(suite.applied,false)
  const observations=readFileSync(join(dir,`slots-${n}.log`),'utf8').trim().split('\n')
    .filter(line=>line.startsWith('{')).map(line=>JSON.parse(line)).filter(value=>value.id!==undefined)
    .map(value=>Object.fromEntries(allowed.map(key=>[key,value[key]])))
    .sort((a,b)=>a.id.localeCompare(b.id))
  assert.equal(new Set(observations.map(o=>o.id)).size,38)
  assert.equal(observations.length,38)
  assert.ok(observations.every(o=>o.audit.state==='complete'&&o.audit.violations===0&&o.tokenCountComplete))
  const target={fixed:suite.terminalComparison.fixed.filter(x=>x.task==='pass').length,
    adapted:suite.terminalComparison.adapted.filter(x=>x.task==='pass').length}
  const comparison={planDigest:suite.planDigest,originalProfile:suite.originalProfile,lastAcceptedProfile:suite.lastAcceptedProfile,
    outcome:suite.outcome,target,auditedCases:observations.length,modelCalls:suite.modelCalls,fixtureTokens:suite.tokens,
    gateDecisions:suite.rounds.map(r=>r.decision),observations}
  return { comparison,seconds:suite.elapsedMs/1000,peakProcesses:suite.peakProcesses }
}
const two=load(2),three=load(3)
assert.deepEqual(two.comparison,three.comparison)
const {observations,...same}=two.comparison
console.log(JSON.stringify({
  commit:'c0b67efa9c',kind:'DSH source, full audited profile, scripted provider, fresh isolated per-case sessions (no real tokens)',
  node:process.versions.node,samples:{slots2:{seconds:two.seconds,peakProcesses:two.peakProcesses},slots3:{seconds:three.seconds,peakProcesses:three.peakProcesses}},
  speedRatioSlots2OverSlots3:two.seconds/three.seconds,
  identical:same,observationsSha256:createHash('sha256').update(JSON.stringify(observations)).digest('hex'),
  limits:'Single paired runs in order 2 then 3; no model, provider, variance estimate or production claim.',
},null,2))
