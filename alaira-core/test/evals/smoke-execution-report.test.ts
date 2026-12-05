import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifySmokeExecutionReport } from '../../src/evals/smoke-execution-report.ts'

const detail = { version: '1.0.0', attempted: true, turnCompleted: true, responded: true,
  tokens: 2, modelCalls: 1, costComplete: true, task: 'synthetic secret', response: 'do not echo' }
const summary = { planned: 6, attempted: 5, turnsCompleted: 4, responded: 4, passed: 1, failed: 1, judgePending: 1,
  infraErrors: 1, unknown: 1, tokens: 9, modelCalls: 5, tokenCostComplete: false }
function report(version = 2) {
  return {
    format: 'alaira-smoke-execution-report', version,
    results: [{ summary: structuredClone(summary), details: [
      { ...detail, taskId: 'a', status: 'passed', outcome: 'pass', reason: 'checks-passed', usage: { inputTokens: 1, outputTokens: 1 } },
      { ...detail, taskId: 'b', status: 'judge-pending', outcome: 'unknown', reason: 'judge-pending' },
      { ...detail, taskId: 'c', status: 'failed', outcome: 'fail', reason: 'checks-failed' },
      { ...detail, taskId: 'd', status: 'infrastructure-error', outcome: 'infra_error', reason: 'evaluator-error',
        tokens: 1, costComplete: false, turnCompleted: false, responded: false },
      { ...detail, taskId: 'e', status: 'unknown', outcome: 'unknown', reason: 'judge-unknown' },
      { ...detail, taskId: 'f', status: 'not-run', outcome: null, reason: null, tokens: null, modelCalls: null, costComplete: null,
        attempted: false, turnCompleted: false, responded: false },
    ] }],
  }
}

test('reconciles only allowlisted counts and distinguishes pending, failure, infrastructure and missing', () => {
  assert.deepEqual(verifySmokeExecutionReport(report()), [summary])
  const legacy = report(1)
  const legacySummary = legacy.results[0]!.summary as Partial<typeof summary>
  for (const key of ['failed', 'judgePending', 'infraErrors', 'unknown', 'tokenCostComplete'] as const) delete legacySummary[key]
  assert.deepEqual(verifySmokeExecutionReport(legacy), [summary])
})

test('rejects tampered aggregate totals and status labels', () => {
  const wrongTotals = report()
  wrongTotals.results[0]!.summary.tokens++
  assert.throws(() => verifySmokeExecutionReport(wrongTotals), /TOTAL_tokens/)
  const wrongStatus = report()
  wrongStatus.results[0]!.details[1]!.status = 'failed'
  assert.throws(() => verifySmokeExecutionReport(wrongStatus), /REPORT_STATUS/)
  const wrongSplit = report()
  const metered = wrongSplit.results[0]!.details[0]!
  assert.ok('usage' in metered && metered.usage)
  metered.usage = { inputTokens: 1, outputTokens: 4 }
  assert.throws(() => verifySmokeExecutionReport(wrongSplit), /REPORT_USAGE/)
})

test('rejects duplicate task records and pretending an unattempted case has usage', () => {
  const duplicate = report()
  duplicate.results[0]!.details[1]!.taskId = 'a'
  assert.throws(() => verifySmokeExecutionReport(duplicate), /DUPLICATE_CASE/)
  const meteredMissing = report()
  meteredMissing.results[0]!.details[5]!.tokens = 0
  assert.throws(() => verifySmokeExecutionReport(meteredMissing), /REPORT_METERING/)
})

test('rejects contradictory partial usage and complete passes without any response or call', () => {
  const partial = report()
  const metered = partial.results[0]!.details[0]!
  metered.costComplete = false
  assert.ok('usage' in metered && metered.usage)
  metered.usage = { inputTokens: 3, outputTokens: 1 }
  assert.throws(() => verifySmokeExecutionReport(partial), /REPORT_USAGE/)
  const absent = report()
  const pass = absent.results[0]!.details[0]!
  Object.assign(pass, { turnCompleted: false, responded: false, tokens: 0, modelCalls: 0, usage: null })
  absent.results[0]!.summary.modelCalls--
  absent.results[0]!.summary.tokens -= 2
  absent.results[0]!.summary.responded--
  absent.results[0]!.summary.turnsCompleted--
  assert.throws(() => verifySmokeExecutionReport(absent), /REPORT_METERING/)
})

function meteredV3() {
  const digest = 'a'.repeat(64)
  const row = (taskId: string) => ({
    ...detail, taskId, status: 'passed', outcome: 'pass', reason: 'checks-passed', tokens: 4,
    usage: { inputTokens: 3, outputTokens: 1 },
    metering: { attempts: [{
      state: 'committed', turn: 1, step: 1, finishReason: 'stop', generationId: null,
      uncachedInputTokens: 1, cacheReadTokens: 1, cacheWriteTokens: 1, outputTokens: 1, reportedTotalTokens: 4,
    }], retriesStarted: 0, retryEvents: 0 },
    billing: { providerReportedUsd: null, estimated: { currency: 'USD', amount: 0 } },
    judgeBilling: undefined as undefined | {
      modelCalls: number; tokenCostComplete: boolean; providerReportedUsd: number | null; billingComplete: boolean
    },
  })
  return {
    format: 'alaira-smoke-execution-report', version: 3, host: 'dsh-sdk',
    provenance: { configDigest: digest, dsh: {
      entrySha256: digest, nodeSha256: digest, basePatchSha256: [],
      noDelegationPatchSha256: digest, profilePatchSha256: null, verifierSha256: [digest, digest, digest],
    } },
    results: [{
      summary: {
        ...summary, planned: 2, attempted: 2, turnsCompleted: 2, responded: 2, passed: 2,
        failed: 0, judgePending: 0, infraErrors: 0, unknown: 0, modelCalls: 2, tokens: 8, tokenCostComplete: true,
        cost: { unit: 'USD', total: 0, completed: 2, perCompleted: 0, complete: true, basis: 'estimated' },
      },
      details: [row('a'), row('b')],
      tariff: { currency: 'USD', asOf: '2026-12-05', inputPerMTok: 0, outputPerMTok: 0, sourceDigest: digest },
    }],
  }
}

test('v3 reconciles separate input and output buckets even when the grand total still matches', () => {
  const fixture = meteredV3()
  assert.equal(verifySmokeExecutionReport(fixture)[0]?.tokens, 8)
  const row = fixture.results[0]!.details[0]!
  row.usage.inputTokens--
  row.usage.outputTokens++
  assert.throws(() => verifySmokeExecutionReport(fixture), /REPORT_ATTEMPTS/)
})

test('v3 rejects zero-call complete SDK evidence and truncated attempts claiming completeness', () => {
  const fixture = meteredV3()
  const second = fixture.results[0]!.details[1]!
  second.metering.attempts[0]!.finishReason = 'max-tokens'
  assert.throws(() => verifySmokeExecutionReport(fixture), /REPORT_ATTEMPTS/)
  Object.assign(second, { status: 'unknown', outcome: 'unknown', modelCalls: 0, tokens: 0,
    turnCompleted: false, responded: false, metering: null, usage: null })
  Object.assign(second.billing, { estimated: null })
  assert.throws(() => verifySmokeExecutionReport(fixture), /REPORT_ATTEMPTS/)
})

test('v3 reconstructs the USD cost, basis and judge amount independently', () => {
  const fixture = meteredV3()
  const { summary, details } = fixture.results[0]!
  details[0]!.judgeBilling = { modelCalls: 1, tokenCostComplete: true, providerReportedUsd: 0.25, billingComplete: true }
  summary.cost = { ...summary.cost, basis: 'mixed', total: 0.25, perCompleted: 0.125 }
  assert.equal(verifySmokeExecutionReport(fixture)[0]?.tokenCostComplete, true)
  for (const cost of [
    { ...summary.cost, basis: 'estimated' },
    { ...summary.cost, complete: false, perCompleted: 0 },
    { ...summary.cost, total: 0, perCompleted: 0 },
    { ...summary.cost, completed: 1, perCompleted: 0.25 },
  ]) {
    const tampered = structuredClone(fixture)
    tampered.results[0]!.summary.cost = cost
    assert.throws(() => verifySmokeExecutionReport(tampered), /REPORT_COST_SUMMARY/)
  }
})
