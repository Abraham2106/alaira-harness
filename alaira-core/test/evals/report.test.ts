import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import { decideVariant, selectVariant } from '../../src/evals/decide.ts'
import { productReport, renderReportMarkdown } from '../../src/evals/report.ts'
import type { ExecutionRecord, ProductSuite, RunContext, Variant } from '../../src/evals/types.ts'

const run: RunContext = {
  runId: 'run', suiteHash: 'a'.repeat(64), policyHash: 'b'.repeat(64), subjectDigest: 'c'.repeat(64),
  profileDigest: 'd'.repeat(64), evaluatorFingerprint: 'e'.repeat(64), hostDigest: 'f'.repeat(64), judgeCalibrated: true,
}
const taskId = 'private-test-case-identifier'
const caseEntry = {
  meta: {
    format: 'alaira-product-case', formatVersion: 1, taskId, taskVersion: '1.0.0', family: 'F1',
    category: 'typical', split: 'test', critical: true, smoke: false, groupId: 'one',
    origin: 'authored', status: 'approved', author: 'agent:a', reviewedBy: 'agent:b',
  } as const,
  task: parseTaskManifest({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: taskId, version: '1.0.0',
    title: 'Fixture', modality: 'text', input: { instructions: 'Return OK', fixtures: {} },
    verifier: { kind: 'exact-text', expected: 'OK' }, requires: ['text'],
  }, 'synthetic-report'),
}
const suite: ProductSuite = {
  suiteHash: run.suiteHash, policyHash: run.policyHash, cases: [caseEntry], rubrics: [],
  policy: { version: 1, status: 'approved', approvedBy: 'agent:b', total: { floor: 1, mode: 'point' },
    families: [{ family: 'F1', floor: 1, mode: 'point' }], maxUnknownRate: 0.05, smokeMinPassed: 1, repetitions: 1 },
}
const first: Variant = { key: 'a', provider: 'local', model: 'first', pricing: { kind: 'local' } }
const second: Variant = { key: 'b', provider: 'local', model: 'second|\nline', pricing: { kind: 'local' } }
function row(variant: Variant, wallMs: number, fields: Partial<ExecutionRecord> = {}): ExecutionRecord {
  return {
    key: { runId: 'run', variantKey: variant.key, taskId, taskVersion: '1.0.0', repetition: 1 },
    outcome: 'pass', reason: 'checks-passed', failedChecks: [], wallMs, abandonedAttempts: 0,
    cost: { unit: 'tokens', total: 10, modelCalls: 1, complete: true }, ...fields,
  }
}

test('selects the cheapest eligible variant, with deterministic ties and compatibility checks', () => {
  const a = decideVariant(suite, 'test', first, [row(first, 50)], run)
  const b = decideVariant(suite, 'test', second, [row(second, 40)], run)
  assert.equal(selectVariant([a, b]).variantKey, 'b')
  assert.equal(selectVariant([{ ...a, cost: b.cost }, b]).variantKey, 'a')
  assert.equal(selectVariant([a, { ...b, comparisonDigest: 'mismatched' }]).status, 'incomparable')
  assert.equal(selectVariant([a, { ...b, cost: { ...b.cost, unit: 'USD' } }]).status, 'incomparable')
  assert.equal(selectVariant([{ ...a, cost: { ...a.cost, basis: 'reported' } }, { ...b, cost: { ...b.cost, basis: 'estimated' } }]).status, 'incomparable')
  assert.equal(selectVariant([{ ...a, cost: { ...a.cost, basis: 'mixed' } }, b]).status, 'incomparable')
  assert.equal(a.total.rate, 1)
  assert.equal(a.total.cases, 1)
  assert.ok(a.total.interval.lower < 1)
})

test('selection stays incomparable when no variant is eligible because evidence is provisional or incomplete', () => {
  const devSuite: ProductSuite = { ...suite, cases: [{ ...caseEntry, meta: { ...caseEntry.meta, split: 'dev' } }] }
  const provisional = decideVariant(devSuite, 'dev', first, [row(first, 50)], run)
  const incomplete = decideVariant(suite, 'test', first, [], run)
  assert.equal(provisional.status, 'provisional')
  assert.equal(incomplete.status, 'incomplete')
  assert.equal(selectVariant([provisional]).status, 'incomparable')
  assert.equal(selectVariant([incomplete]).status, 'incomparable')
  assert.deepEqual(selectVariant([]), { status: 'incomparable', reasons: ['no-evidence'] })
  const rejected = decideVariant(suite, 'test', first, [row(first, 50, { outcome: 'fail', reason: 'checks-failed' })], run)
  assert.equal(rejected.status, 'rejected')
  assert.equal(selectVariant([rejected]).status, 'none')
})

test('incomplete estimated cost is labeled incomplete without claiming it is a lower bound', () => {
  const api: Variant = { key: 'api', provider: 'example', model: 'model',
    pricing: { kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 2,
      asOf: '2026-11-26', source: 'test-fixture' } }
  const report = productReport(suite, 'test', [api], [row(api, 50, {
    usage: { inputTokens: 1_000_000, outputTokens: 0 },
    cost: { unit: 'tokens', total: 10, modelCalls: 1, complete: false },
  })], run, 0)
  const markdown = renderReportMarkdown(report)
  assert.match(markdown, /1\.0000 USD total \(incompleto\) · estimado/)
  assert.doesNotMatch(markdown, /≥ 1\.0000 USD/)
})

test('uncalibrated judgments cannot make a variant eligible or cause a rejection by themselves', () => {
  const judged: ProductSuite = { ...suite, cases: [{ ...caseEntry, meta: { ...caseEntry.meta, judge: { rubricId: 'rubric' } } }] }
  const uncalibrated = { ...run, judgeCalibrated: false }
  const output = decideVariant(judged, 'test', first, [
    row(first, 50, { outcome: 'fail', reason: 'judge-incorrect', judge: { verdict: 'incorrect', explanation: 'example' } }),
  ], uncalibrated)
  assert.equal(output.status, 'provisional')
  assert.equal(output.uncalibratedJudgements, 1)
  assert.deepEqual(output.reasons, ['judge-uncalibrated'])
  assert.equal(output.total.rate, 0)
  assert.equal(output.cost.perCompleted, null)
  assert.equal(decideVariant(judged, 'test', first, [
    row(first, 50, { outcome: 'unknown', reason: 'judge-pending' }),
  ], uncalibrated).status, 'incomplete')
  assert.equal(decideVariant(judged, 'test', first, [
    row(first, 50, { outcome: 'fail', reason: 'checks-failed' }),
  ], uncalibrated).status, 'rejected')
})

test('held-out reports aggregate identifiers, escape rendered cells and flag test reuse', () => {
  const records = [row(first, 50, {
    outcome: 'fail', failedChecks: ['private-test-check'], reason: 'checks-failed',
    judge: { verdict: 'incorrect', explanation: 'private-test-explanation' },
  }), row(second, 50)]
  const report = productReport(suite, 'test', [first, second], records, run, 5)
  const markdown = renderReportMarkdown(report)
  const json = JSON.stringify(report)
  assert.equal(renderReportMarkdown(productReport(suite, 'test', [first, second], records, run, 5)), markdown)
  assert.equal(report.variants[0]?.criticalFailures, 1)
  assert.equal(report.selection.variantKey, 'b')
  assert.match(markdown, /second&#124; line/)
  assert.match(markdown, /cinco veces/)
  for (const privateValue of [taskId, 'private-test-check', 'private-test-explanation']) {
    assert.ok(!markdown.includes(privateValue))
    assert.ok(!json.includes(privateValue))
  }
})
