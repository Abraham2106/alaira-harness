import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { classify, profileFrom, selectTransfer } from './recipe-v2.mjs'

const recipe = JSON.parse(readFileSync(new URL('./tinsel/recipe.v2.json', import.meta.url), 'utf8'))
const row = (status, input, calls) => ({ arm: 'base', attempt: 1, status, cost: { complete: true, modelCalls: calls, total: input + 50 },
  usage: { inputTokens: input, outputTokens: 50 }, policyAudit: { state: 'complete', violations: 0 } })

test('profile uses only complete base first attempts', () => {
  const p = profileFrom([row('pass', 60000, 6), row('fail', 30000, 4), { ...row('pass', 1, 1), arm: 'candidate' }], 'm')
  assert.equal(p.tasks, 2)
  assert.equal(p.traits.inputTokensPerCall, 9000)
  assert.equal(p.traits.verifiedShare, 0.5)
})

test('apply never selects a component without verified evidence, even if its condition holds', () => {
  const p = profileFrom([row('pass', 60000, 6)], 'm')
  assert.deepEqual(selectTransfer(recipe, p).chosen, [])
  assert.equal(selectTransfer(recipe, p).active, false)
})

test('apply selects verified components whose trait condition holds, and only those', () => {
  const verified = { ...recipe, components: recipe.components.map(c => ({ ...c, evidence: { ...c.evidence, verifiedOn: ['stealth/tinsel-alpha'] } })) }
  assert.deepEqual(selectTransfer(verified, profileFrom([row('pass', 60000, 6)], 'm')).chosen, [], 'a declaration is not evidence')
  assert.deepEqual(selectTransfer(verified, profileFrom([row('pass', 60000, 6)], 'm'), () => true).chosen, ['context-boundary', 'read-tool-surface'])
  assert.deepEqual(selectTransfer(verified, profileFrom([row('pass', 6000, 2)], 'm'), () => true).chosen, [])
})

test('classification comes from the interaction of measured gains', () => {
  assert.equal(classify(null, 30, true), null)
  assert.equal(classify(40, 25, true), 'transfers-to-nemotron')
  assert.equal(classify(40, 5, true), 'conditional')
  assert.equal(classify(40, 5, false), 'tinsel-specific')
  assert.equal(classify(10, 40, true), 'no-verified-gain')
})
