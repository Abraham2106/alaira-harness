import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadProductSuite } from '../../src/evals/suite-loader.ts'
import { FAMILIES } from '../../src/evals/types.ts'

test('product catalog verifies all 60 cases, artifacts, quotas and smoke families', async () => {
  const suite = await loadProductSuite(
    fileURLToPath(new URL('../../catalogs/product-v1', import.meta.url)),
    fileURLToPath(new URL('../../catalogs/confirmatory-alaira-owned', import.meta.url)),
  )
  const development = suite.cases.filter(entry => entry.meta.split === 'dev')
  const heldOut = suite.cases.filter(entry => entry.meta.split === 'test')
  assert.equal(suite.cases.length, 60)
  assert.equal(development.length, 20)
  assert.equal(heldOut.length, 40)
  assert.ok(heldOut.every(entry => !entry.meta.smoke && entry.meta.status === 'approved' &&
    entry.meta.origin === 'authored' && entry.meta.reviewedBy !== entry.meta.author))
  for (const [category, target] of [['typical', 24], ['edge', 8], ['abstain', 8]] as const) {
    assert.equal(heldOut.filter(entry => entry.meta.category === category).length, target)
  }
  for (const family of FAMILIES) assert.equal(heldOut.filter(entry => entry.meta.family === family).length, 5)
  const devGroups = new Set(development.map(entry => entry.meta.groupId))
  assert.ok(heldOut.every(entry => !devGroups.has(entry.meta.groupId)))
  assert.equal(heldOut.filter(entry => entry.meta.judge !== undefined).length, 5)
  assert.equal(suite.policy.status, 'approved')
  assert.equal(suite.policy.approvedBy, 'agent:gpt-6')
  assert.equal(suite.policy.total.floor, 0.8)
  assert.equal(suite.policy.total.mode, 'lower')
  assert.ok(development.every(entry => entry.meta.status === 'approved' && entry.meta.origin === 'authored'))
  for (const [category, target] of [['typical', 12], ['edge', 4], ['abstain', 4]] as const) {
    assert.equal(development.filter(entry => entry.meta.category === category).length, target)
  }
  const smoke = development.filter(entry => entry.meta.smoke)
  assert.equal(smoke.length, 10)
  assert.deepEqual([...new Set(smoke.map(entry => entry.meta.family))].sort(), FAMILIES)
  for (const family of FAMILIES) assert.ok(development.filter(entry => entry.meta.family === family).length >= 2)
  assert.ok(development.some(entry => entry.meta.judge !== undefined))
})
