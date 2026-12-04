import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import type { ExecutionRecord, ProductCase, ProductSuite } from '../../src/evals/types.ts'
import { evaluateSmoke } from '../../src/evals/smoke.ts'

function makeCase(index: number, options: { critical?: boolean, judged?: boolean, split?: 'dev' | 'test', smoke?: boolean } = {}): ProductCase {
  const taskId = `smoke-fixture-${String(index).padStart(2, '0')}`
  const task = parseTaskManifest({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: taskId, version: '1.0.0', title: taskId,
    modality: 'text', input: { fixtures: {} }, verifier: { kind: 'exact-text', expected: 'OK', normalize: 'trim' },
  }, `constructed-${taskId}`)
  return {
    task,
    meta: {
      format: 'alaira-product-case', formatVersion: 1, taskId, taskVersion: '1.0.0', family: 'F1',
      category: 'typical', split: options.split ?? 'dev', critical: options.critical ?? false,
      smoke: options.smoke ?? true, groupId: taskId, origin: 'authored', status: 'draft', author: 'fixture',
      ...(options.judged ? { judge: { rubricId: 'fixture-rubric' } } : {}),
    },
  }
}

function makeSuite(overrides: { criticalAt?: number, judgedAt?: number, splitAt?: number, smokeAt?: number } = {}): ProductSuite {
  const cases = Array.from({ length: 10 }, (_, index) => makeCase(index + 1, {
    critical: overrides.criticalAt === index + 1,
    judged: overrides.judgedAt === index + 1,
    split: overrides.splitAt === index + 1 ? 'test' : 'dev',
    smoke: overrides.smokeAt !== index + 1,
  }))
  return {
    cases, rubrics: [],
    policy: {
      version: 1, status: 'draft', repetitions: 3, total: { floor: 0.9, mode: 'lower' },
      families: [], maxUnknownRate: 0.1, smokeMinPassed: 9,
    },
    suiteHash: 'constructed-suite', policyHash: 'constructed-policy',
  }
}

function rows(outcomes: readonly ExecutionRecord['outcome'][], options: { pendingAt?: number, judgeAt?: number } = {}): ExecutionRecord[] {
  return outcomes.map((outcome, index) => ({
    key: { runId: 'fixture-run', variantKey: 'fixture-variant', taskId: `smoke-fixture-${String(index + 1).padStart(2, '0')}`, taskVersion: '1.0.0', repetition: 1 },
    outcome,
    reason: options.pendingAt === index + 1 ? 'judge-pending' : outcome === 'pass' ? 'checks-passed' : outcome === 'infra_error' ? 'evaluator-error' : 'checks-failed',
    failedChecks: [], wallMs: 1,
    cost: { unit: 'tokens', total: 0, modelCalls: 0, complete: true },
    abandonedAttempts: 0,
    ...(options.judgeAt === index + 1 ? { judge: { verdict: 'correct' as const, explanation: 'fixture evidence' } } : {}),
  }))
}

const calibrated = { judgeCalibrated: true }

test('passes 9 of 10 single-repetition dev smoke cases when all other gates hold', () => {
  const result = evaluateSmoke(makeSuite(), rows(['pass','pass','pass','pass','pass','pass','pass','pass','pass','fail']), calibrated)
  assert.equal(result.decision, 'pass')
  assert.equal(result.passed, 9)
  assert.equal(result.required, 9)
  assert.equal(result.planned, 10)
  assert.equal(result.executed, 10)
  assert.deepEqual(result.reasons, [])
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.reasons))
})

test('fails at 8 of 10 and when one execution is missing', () => {
  const eight = evaluateSmoke(makeSuite(), rows(['pass','pass','pass','pass','pass','pass','pass','pass','fail','fail']), calibrated)
  assert.equal(eight.decision, 'fail')
  assert.equal(eight.passed, 8)
  assert.ok(eight.reasons.includes('below-smoke-minimum'))

  const missing = evaluateSmoke(makeSuite(), rows(['pass','pass','pass','pass','pass','pass','pass','pass','pass']).slice(0, 9), calibrated)
  assert.equal(missing.missingExecutions, 1)
  assert.equal(missing.decision, 'fail')
  assert.ok(missing.reasons.includes('missing-executions'))
})

test('fails if any critical case fails even when the aggregate minimum is met', () => {
  const suite = makeSuite({ criticalAt: 1 })
  const result = evaluateSmoke(suite, rows(['fail','pass','pass','pass','pass','pass','pass','pass','pass','pass']), calibrated)
  assert.equal(result.passed, 9)
  assert.equal(result.criticalFailures, 1)
  assert.equal(result.decision, 'fail')
  assert.ok(result.reasons.includes('critical-failures'))
})

test('infrastructure errors and pending judgments cannot pass smoke', () => {
  const infra = evaluateSmoke(makeSuite(), rows(['infra_error','pass','pass','pass','pass','pass','pass','pass','pass','pass']), calibrated)
  assert.equal(infra.passed, 9)
  assert.equal(infra.infraErrors, 1)
  assert.equal(infra.decision, 'fail')
  assert.ok(infra.reasons.includes('infra-errors'))

  const pending = evaluateSmoke(makeSuite({ judgedAt: 1 }), rows(['unknown','pass','pass','pass','pass','pass','pass','pass','pass','pass'], { pendingAt: 1 }), calibrated)
  assert.equal(pending.passed, 9)
  assert.equal(pending.judgePending, 1)
  assert.equal(pending.decision, 'fail')
  assert.ok(pending.reasons.includes('judge-pending'))
})

test('uncalibrated judged pass evidence is excluded from the pass count', () => {
  const suite = makeSuite({ judgedAt: 10 })
  const result = evaluateSmoke(suite, rows(['pass','pass','pass','pass','pass','pass','pass','pass','fail','pass'], { judgeAt: 10 }), { judgeCalibrated: false })
  assert.equal(result.uncalibratedJudged, 1)
  assert.equal(result.passed, 8)
  assert.equal(result.decision, 'fail')
  assert.ok(result.reasons.includes('below-smoke-minimum'))
})

test('requires exactly ten dev smoke cases and repetition 1', () => {
  assert.throws(() => evaluateSmoke(makeSuite({ smokeAt: 10 }), rows(Array(10).fill('pass')), calibrated), /smoke-requires-ten-dev-cases/)
  assert.throws(() => evaluateSmoke(makeSuite({ splitAt: 10 }), rows(Array(10).fill('pass')), calibrated), /smoke-requires-ten-dev-cases/)
  const wrongRepetition = rows(Array(10).fill('pass'))
  wrongRepetition[0] = { ...wrongRepetition[0]!, key: { ...wrongRepetition[0]!.key, repetition: 2 } }
  assert.throws(() => evaluateSmoke(makeSuite(), wrongRepetition, calibrated), /smoke-repetition-must-be-one/)
})
