import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fromEfficiencyRow, fromMixAttemptRow, readAttemptReceipts, readMixAttemptReceipts } from './attempt-receipt.ts'
import { attemptId, completeAttempt, controlDue, observedSpend, validateReceipts } from './evidence.mjs'

const at = '2026-12-06T22:02:13.000Z'
const planDigest = 'a'.repeat(64)
const cost = { unit: 'tokens', total: 50_000, modelCalls: 2, complete: true } as const
const efficiencyRow = {
  at, planDigest, task: 'dev-0', arm: 'base', attempt: 1, status: 'fail', wallMs: 100,
  timing: { gapWaitMs: 10.25, providerMs: 65.5 },
  cost, usage: { inputTokens: 49_999, outputTokens: 1 },
  policyAudit: { state: 'complete', violations: 0 }, budget: { strict: true },
  egress: { forwarded: 2, blocked: 0 }, toolObservation: { calls: 3, errors: 1 },
} as const
const infraRow = {
  at, planDigest, task: 'dev-1', arm: 'candidate', attempt: 1, status: 'infra', category: 'rate-limit-daily',
  wallMs: 200, cost: { unit: 'tokens', total: 8, modelCalls: 1, complete: false },
  egress: { forwarded: 1, blocked: 0 }, retryAfterSeconds: 900,
} as const
const closingRow = { at, planDigest, terminal: 'paused-daily', completePairs: 0, of: 12, retryAfterSeconds: 900 }
const mixRow = {
  at, identity: 'b'.repeat(64), launcherRevision: 'c'.repeat(64), task: 'ax-xref-02-quarry', live: true,
  complete: true, status: 'pass', evaluatorFailure: null, reportedCost: cost, violations: 0,
  budget: { cap: null, charged: 50_000, remaining: null, reserved: 2, unsettled: 0, discrepant: false },
  requests: 2, blocked: 0, rules: [], rateLimit: null, retryAfterSeconds: null,
} as const
const pausedMixRow = {
  ...mixRow, live: false, complete: false, status: 'incomplete', evaluatorFailure: 'turn-not-complete:max-tokens',
  reportedCost: null, violations: null, budget: { ...mixRow.budget, unsettled: 1 }, requests: 1, blocked: 1,
  rules: ['frozen-harness'], rateLimit: 'daily', retryAfterSeconds: 910,
} as const

function fixture(t: TestContext, filename: string, contents: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'alaira-attempt-receipt-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const path = join(dir, filename)
  writeFileSync(path, contents)
  return path
}

test('preserves efficiency fields and evidence for complete and infrastructure attempts', () => {
  const attempt = fromEfficiencyRow(efficiencyRow)
  const infra = fromEfficiencyRow(infraRow)
  const closing = fromEfficiencyRow(closingRow)
  const metadata = { receiptVersion: 1, source: 'efficiency' }
  assert.deepEqual(attempt, { ...efficiencyRow, ...metadata })
  assert.deepEqual(infra, { ...infraRow, ...metadata })
  assert.deepEqual(closing, { ...closingRow, ...metadata })
  assert.equal(completeAttempt(attempt), true)
  assert.equal(completeAttempt(infra), false)
  assert.equal(controlDue(attempt, 120_000), true)
  assert.deepEqual(observedSpend([attempt, infra]), observedSpend([efficiencyRow, infraRow]))
  const evidence = validateReceipts([attempt, infra, closing], planDigest)
  assert.deepEqual([...evidence.complete.keys()], [attemptId('dev-0', 'base', 1)])
  assert.deepEqual(evidence.terminals, [closing])
})

test('recovers every Mix field from the canonical receipt, including nulls and blocked requests', () => {
  for (const row of [mixRow, pausedMixRow]) {
    const { receiptVersion, source, cost, egress, ...fields } = fromMixAttemptRow(row)
    assert.equal(receiptVersion, 1)
    assert.equal(source, 'mix')
    assert.ok(egress)
    assert.deepEqual(egress, { forwarded: row.requests, blocked: row.blocked, rules: row.rules })
    assert.deepEqual({
      ...fields, reportedCost: cost, requests: egress.forwarded, blocked: egress.blocked, rules: egress.rules,
    }, row)
  }
})

test('reads both legacy filenames and detects each row independently without rewriting the files', t => {
  // The baseline report also accepts rows without timestamps, egress, or a full cost breakdown.
  const sparseMix = {
    identity: mixRow.identity, task: 'task-1', live: true, complete: true, status: 'pass',
    reportedCost: { complete: true, total: 345 }, violations: 0,
  } as const
  const efficiency = [efficiencyRow, infraRow, closingRow]
  const mix = [sparseMix, pausedMixRow, mixRow]
  for (const [name, rows, expected] of [
    ['receipts.jsonl', efficiency, efficiency.map(fromEfficiencyRow)],
    ['attempts.jsonl', mix, mix.map(fromMixAttemptRow)],
    ['combined.jsonl', [efficiencyRow, pausedMixRow, closingRow],
      [fromEfficiencyRow(efficiencyRow), fromMixAttemptRow(pausedMixRow), fromEfficiencyRow(closingRow)]],
  ] as const) {
    const contents = rows.map(row => JSON.stringify(row)).join('\r\n\r\n')
    const path = fixture(t, name, contents)
    assert.deepEqual(readAttemptReceipts(path), expected)
    assert.equal(readFileSync(path, 'utf8'), contents)
  }
  assert.deepEqual(fromMixAttemptRow(sparseMix), {
    receiptVersion: 1, source: 'mix', identity: sparseMix.identity, task: sparseMix.task,
    live: true, complete: true, status: 'pass', cost: sparseMix.reportedCost, violations: 0,
  })
})

test('rejects unknown and ambiguous rows with their physical line number', t => {
  for (const row of [
    null, { task: 'dev-0' }, { ...mixRow, planDigest },
    { ...mixRow, complete: 'yes' }, { ...mixRow, reportedCost: { complete: true } },
  ]) {
    const path = fixture(t, 'attempts.jsonl', JSON.stringify(mixRow) + '\n\n' + JSON.stringify(row))
    assert.throws(() => readAttemptReceipts(path), /attempts\.jsonl:3: unknown or malformed attempt receipt/)
  }
})

test('reads Mix-only logs and rejects efficiency receipts in them', t => {
  const mix = fixture(t, 'attempts.jsonl', JSON.stringify(mixRow))
  const mixed = fixture(t, 'attempts.jsonl', [mixRow, closingRow].map(row => JSON.stringify(row)).join('\n'))
  assert.deepEqual(readMixAttemptReceipts(mix), [fromMixAttemptRow(mixRow)])
  assert.throws(() => readMixAttemptReceipts(mixed), /expected a Mix attempt receipt/)
})

test('rejects malformed JSON and malformed efficiency evidence', t => {
  const invalidJson = fixture(t, 'receipts.jsonl', '{')
  const invalidClosing = fixture(t, 'receipts.jsonl', JSON.stringify({ ...closingRow, task: 'dev-0' }))
  const invalidAttempt = fixture(t, 'receipts.jsonl', JSON.stringify({ ...efficiencyRow, egress: { forwarded: -1 } }))
  const invalidTiming = fixture(t, 'receipts.jsonl', JSON.stringify({ ...efficiencyRow, timing: { gapWaitMs: -1, providerMs: 65 } }))
  assert.throws(() => readAttemptReceipts(invalidJson), /receipts\.jsonl:1: invalid attempt receipt JSON/)
  assert.throws(() => readAttemptReceipts(invalidClosing), /receipts\.jsonl:1: efficiency evidence: invalid window terminal/)
  assert.throws(() => readAttemptReceipts(invalidAttempt), /receipts\.jsonl:1: malformed efficiency attempt receipt/)
  assert.throws(() => readAttemptReceipts(invalidTiming), /receipts\.jsonl:1: efficiency evidence: invalid attempt timing/)
})
