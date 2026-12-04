import assert from 'node:assert/strict'
import test from 'node:test'
import { scoreGroup, wilsonInterval } from '../../src/evals/stats.ts'
import type { ExecutionRecord } from '../../src/evals/types.ts'

const wilsonVectors = [
  { rate: 45 / 50, cases: 50, lower: 0.786398, upper: 0.956524 },
  { rate: 1, cases: 50, lower: 0.928652, upper: 1 },
  { rate: 0, cases: 10, lower: 0, upper: 0.277533 },
  { rate: 38.5 / 40, cases: 40, lower: 0.852658, upper: 0.991292 },
  { rate: 39 / 40, cases: 40, lower: 0.871186, upper: 0.995573 },
  { rate: 1, cases: 40, lower: 0.912378, upper: 1 },
  { rate: 1, cases: 10, lower: 0.722467, upper: 1 },
] as const

for (const vector of wilsonVectors) {
  test('Wilson interval matches documented vector p=' + vector.rate + ', n=' + vector.cases, () => {
    const interval = wilsonInterval(vector.rate, vector.cases)
    assert.ok(Math.abs(interval.lower - vector.lower) < 1e-6)
    assert.ok(Math.abs(interval.upper - vector.upper) < 1e-6)
  })
}

test('zero cases returns the full interval', () => {
  assert.deepEqual(wilsonInterval(0, 0), { lower: 0, upper: 1 })
})

test('rates outside [0, 1] throw', () => {
  assert.throws(() => wilsonInterval(-0.01, 2), RangeError)
  assert.throws(() => wilsonInterval(1.01, 2), RangeError)
})

function execution(
  taskId: string,
  repetition: number,
  outcome: ExecutionRecord['outcome'],
): ExecutionRecord {
  return {
    key: { runId: 'run', variantKey: 'variant', taskId, taskVersion: '1', repetition },
    outcome,
    reason: '',
    failedChecks: [],
    wallMs: 0,
    cost: { unit: 'tokens', total: 0, modelCalls: 0, complete: true },
    abandonedAttempts: 0,
  }
}

test('planned repetitions are the denominator and missing runs do not pass', () => {
  const score = scoreGroup(
    [
      execution('alpha', 1, 'pass'),
      execution('beta', 1, 'pass'),
      execution('beta', 2, 'fail'),
    ],
    [
      { caseKey: 'alpha@1', repetitions: 1 },
      { caseKey: 'beta@1', repetitions: 2 },
      { caseKey: 'gamma@1', repetitions: 1 },
    ],
  )

  assert.equal(score.rate, 0.5)
  assert.equal(score.cases, 3)
  assert.equal(score.executions, 3)
})

test('one pass of two and two passes of two average to 0.75', () => {
  const score = scoreGroup(
    [
      execution('alpha', 1, 'pass'),
      execution('alpha', 2, 'fail'),
      execution('beta', 1, 'pass'),
      execution('beta', 2, 'pass'),
    ],
    [
      { caseKey: 'alpha@1', repetitions: 2 },
      { caseKey: 'beta@1', repetitions: 2 },
    ],
  )

  assert.equal(score.rate, 0.75)
  assert.equal(score.cases, 2)
})

test('records outside the plan throw', () => {
  assert.throws(() => scoreGroup([execution('unknown', 1, 'pass')], []), RangeError)
})

test('duplicate planned repetitions throw even when both records fail', () => {
  assert.throws(
    () => scoreGroup(
      [execution('alpha', 1, 'fail'), execution('alpha', 1, 'fail')],
      [{ caseKey: 'alpha@1', repetitions: 2 }],
    ),
    RangeError,
  )
})

test('record repetition must be a safe integer within the planned range', () => {
  for (const repetition of [0, 3, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(
      () => scoreGroup(
        [execution('alpha', repetition, 'fail')],
        [{ caseKey: 'alpha@1', repetitions: 2 }],
      ),
      RangeError,
    )
  }
})

test('planned repetition count must be a positive safe integer', () => {
  for (const repetitions of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(
      () => scoreGroup([], [{ caseKey: 'alpha@1', repetitions }]),
      RangeError,
    )
  }
})
