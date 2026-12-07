import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openGenerationBudget } from '../eficiencia/round/persistent-budget.mjs'

test('recovery uses one open reservation at a time, and measures the real cap on settlement',()=>{
  const path=join(mkdtempSync(join(tmpdir(),'mix-recovery-budget-')),'meter')
  const options={identity:'t',cap:100,upperBound:()=>90,settleBeforeNext:true}
  const prior=openGenerationBudget(path,options)
  prior.reserve()(25)
  const recovered=openGenerationBudget(path,options)
  const settle=recovered.reserve()
  assert.equal(typeof settle,'function')
  assert.equal(openGenerationBudget(path,options).reserve(),null)
  settle(76)
  const after=openGenerationBudget(path,options)
  assert.equal(after.snapshot().charged,101)
  assert.equal(after.snapshot().discrepant,true)
  assert.equal(after.reserve(),null)
})