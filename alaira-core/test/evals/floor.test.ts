import assert from 'node:assert/strict'
import test from 'node:test'
import { isFloorAttainable, meetsFloor, requiredFloor } from '../../src/evals/floor.ts'
import { wilsonInterval } from '../../src/evals/stats.ts'
import type { Floor, GroupScore } from '../../src/evals/types.ts'

function scoreFor(passRate: number, cases: number): GroupScore {
  return {
    cases,
    executions: cases,
    rate: passRate,
    interval: wilsonInterval(passRate, cases),
  }
}

test('required floor follows the absorbable error budget', () => {
  assert.equal(requiredFloor(50, 5), 0.9)
  assert.equal(requiredFloor(50, 0), 1)
  assert.equal(requiredFloor(50, 50), 0)
  assert.throws(() => requiredFloor(0, 0), RangeError)
  assert.throws(() => requiredFloor(10, 11), RangeError)
})

test('lower-mode attainability matches the documented minimum case counts', () => {
  const lowerFloor = (floor: number): Floor => ({ floor, mode: 'lower' })
  const thresholds = [
    { floor: 0.8, cases: 16 },
    { floor: 0.85, cases: 22 },
    { floor: 0.9, cases: 35 },
    { floor: 0.95, cases: 73 },
    { floor: 0.97, cases: 125 },
  ]

  for (const threshold of thresholds) {
    assert.equal(isFloorAttainable(lowerFloor(threshold.floor), threshold.cases - 1), false)
    assert.equal(isFloorAttainable(lowerFloor(threshold.floor), threshold.cases), true)
  }
})

test('point mode is attainable for any nonempty group', () => {
  assert.equal(isFloorAttainable({ floor: 1, mode: 'point' }, 1), true)
  assert.equal(isFloorAttainable({ floor: 0, mode: 'point' }, 0), false)
})

test('34 of 35 cases at a 0.90 floor misses lower mode but meets point mode', () => {
  const score = scoreFor(34 / 35, 35)

  assert.equal(meetsFloor(score, { floor: 0.9, mode: 'lower' }), false)
  assert.equal(meetsFloor(score, { floor: 0.9, mode: 'point' }), true)
})

test('lower mode matches each documented error allowance', () => {
  const vectors = [
    { cases: 20, floor: 0.8, allowedErrors: 0 },
    { cases: 40, floor: 0.8, allowedErrors: 3 },
    { cases: 40, floor: 0.85, allowedErrors: 1 },
    { cases: 40, floor: 0.9, allowedErrors: 0 },
    { cases: 60, floor: 0.8, allowedErrors: 5 },
    { cases: 60, floor: 0.85, allowedErrors: 3 },
    { cases: 60, floor: 0.9, allowedErrors: 1 },
    { cases: 100, floor: 0.8, allowedErrors: 12 },
    { cases: 100, floor: 0.85, allowedErrors: 8 },
    { cases: 100, floor: 0.9, allowedErrors: 4 },
  ]

  for (const vector of vectors) {
    const bestScore = scoreFor(
      (vector.cases - vector.allowedErrors) / vector.cases,
      vector.cases,
    )
    assert.equal(meetsFloor(bestScore, { floor: vector.floor, mode: 'lower' }), true)

    if (vector.allowedErrors < vector.cases) {
      const nextErrorScore = scoreFor(
        (vector.cases - vector.allowedErrors - 1) / vector.cases,
        vector.cases,
      )
      assert.equal(meetsFloor(nextErrorScore, { floor: vector.floor, mode: 'lower' }), false)
    }
  }
})
