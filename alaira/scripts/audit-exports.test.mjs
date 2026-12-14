import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'

test('trace Alaira aliases, plugin consumers, dynamic imports and local references', () => {
  const report = JSON.parse(execFileSync(process.execPath, ['alaira/scripts/audit-exports.mjs'], {
    encoding: 'utf8', maxBuffer: 8 << 20,
  }))
  const row = symbol => report.exports.find(entry => entry.symbol === symbol)
  assert.equal(row('journalGenesisDigest').explicitAPI, true)
  assert.ok(row('pairStudyReceipts').consumers.includes('test/protocol/execution-plan.test.ts'))
  assert.ok(row('applySealedRegression').consumers.includes('../packages/alaira/self-improving/src/host-start.ts'))
  assert.equal(row('PROPOSER_MOUNT').local, true)
})
