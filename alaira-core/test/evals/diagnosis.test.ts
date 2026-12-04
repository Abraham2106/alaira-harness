import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import type { ExecutionRecord, ProductCase, ProductSuite } from '../../src/evals/types.ts'
import { diagnose, shouldEscalate } from '../../src/evals/diagnosis.ts'

function makeCase(taskId: string, family: ProductCase['meta']['family'], category: ProductCase['meta']['category'], split: ProductCase['meta']['split']): ProductCase {
  const task = parseTaskManifest({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: taskId, version: '1.0.0', title: taskId,
    modality: 'text', input: { fixtures: {} }, verifier: { kind: 'exact-text', expected: 'OK', normalize: 'trim' },
  }, `constructed-${taskId}`)
  return {
    task,
    meta: {
      format: 'alaira-product-case', formatVersion: 1, taskId, taskVersion: '1.0.0', family, category, split,
      critical: false, smoke: split === 'dev', groupId: taskId, origin: 'authored', status: 'draft', author: 'fixture',
    },
  }
}

function makeSuite(cases: readonly ProductCase[]): ProductSuite {
  return {
    cases, rubrics: [],
    policy: {
      version: 1, status: 'draft', repetitions: 1, total: { floor: 0.9, mode: 'lower' },
      families: [], maxUnknownRate: 0.1, smokeMinPassed: 1,
    },
    suiteHash: 'suite', policyHash: 'policy',
  }
}

function record(taskId: string, repetition: number, outcome: ExecutionRecord['outcome'], reason: string = outcome, failedChecks: readonly string[] = []): ExecutionRecord {
  return {
    key: { runId: 'run-current', variantKey: 'v1', taskId, taskVersion: '1.0.0', repetition },
    outcome, reason, failedChecks, wallMs: 1,
    cost: { unit: 'tokens', total: 0, modelCalls: 0, complete: true },
    abandonedAttempts: 0,
  }
}

test('shouldEscalate implements the four documented vectors', () => {
  const options = { rounds: 3, minGain: 0.02, floor: 0.9 }
  assert.equal(shouldEscalate([0.70, 0.71, 0.71, 0.71], options), true)
  assert.equal(shouldEscalate([0.70, 0.75, 0.75, 0.75], options), false)
  assert.equal(shouldEscalate([0.91, 0.91, 0.91, 0.91], options), false)
  assert.equal(shouldEscalate([0.70, 0.71], options), false)
})

test('shouldEscalate uses latest rounds and rejects invalid configuration or rates', () => {
  assert.equal(shouldEscalate([0.70, 0.75, 0.75, 0.75], { rounds: 3, minGain: 0.02, floor: 0.9 }), false)
  assert.equal(shouldEscalate([0.70, 0.75, 0.75, 0.75], { rounds: 2, minGain: 0.02, floor: 0.9 }), true)
  assert.throws(() => shouldEscalate([1.1], { rounds: 1, minGain: 0.02, floor: 0.9 }), RangeError)
  assert.throws(() => shouldEscalate([0.8], { rounds: 0, minGain: 0.02, floor: 0.9 }), RangeError)
})

test('groups dev failures deterministically by family, category, reason and checks, excluding test data', () => {
  const suite = makeSuite([
    makeCase('dev-alpha', 'F2', 'edge', 'dev'),
    makeCase('dev-beta', 'F1', 'typical', 'dev'),
    makeCase('test-secret', 'F1', 'typical', 'test'),
  ])
  const input = [
    record('dev-alpha', 1, 'fail', 'checks-failed', ['b', 'a']),
    record('dev-alpha', 2, 'fail', 'checks-failed', ['a', 'b']),
    record('dev-beta', 1, 'infra_error', 'evaluator-error'),
    record('test-secret', 1, 'fail', 'secret-reason', ['private-check']),
    record('dev-beta', 2, 'pass', 'checks-passed'),
  ]
  const result = diagnose(suite, input)
  assert.deepEqual(result.groups.map(group => [group.family, group.category, group.reason, group.failedChecks, group.executions]), [
    ['F2', 'edge', 'checks-failed', ['a', 'b'], 2],
    ['F1', 'typical', 'evaluator-error', [], 1],
  ])
  assert.deepEqual(result.groups[0]?.cases, ['dev-alpha@1.0.0'])
  assert.equal(JSON.stringify(result).includes('test-secret'), false)
  assert.equal(JSON.stringify(result).includes('secret-reason'), false)
  assert.equal(result.hypothesisTemplate.includes('[cambio]'), true)
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.groups) && Object.isFrozen(result.groups[0]))
  assert.deepEqual(diagnose(suite, [...input].reverse()).groups, result.groups)
})

test('compares per-case dev pass rates and reports both improvements and regressions', () => {
  const suite = makeSuite([
    makeCase('dev-better', 'F3', 'typical', 'dev'),
    makeCase('dev-worse', 'F7', 'abstain', 'dev'),
    makeCase('test-hidden', 'F3', 'typical', 'test'),
  ])
  const previous = [
    record('dev-better', 1, 'fail'), record('dev-better', 2, 'fail'),
    record('dev-worse', 1, 'pass'), record('dev-worse', 2, 'pass'),
    record('test-hidden', 1, 'pass'),
  ]
  const current = [
    record('dev-better', 1, 'pass'), record('dev-better', 2, 'pass'),
    record('dev-worse', 1, 'pass'), record('dev-worse', 2, 'fail'),
    record('test-hidden', 1, 'fail', 'leak'),
  ]
  const result = diagnose(suite, current, previous)
  assert.deepEqual(result.comparisons.map(({ caseKey, previousPassRate, currentPassRate, direction }) => ({
    caseKey, previousPassRate, currentPassRate, direction,
  })), [
    { caseKey: 'dev-better@1.0.0', previousPassRate: 0, currentPassRate: 1, direction: 'improved' },
    { caseKey: 'dev-worse@1.0.0', previousPassRate: 1, currentPassRate: 0.5, direction: 'worsened' },
  ])
  assert.deepEqual(result.improving.map(row => row.caseKey), ['dev-better@1.0.0'])
  assert.deepEqual(result.worsening.map(row => row.caseKey), ['dev-worse@1.0.0'])
  assert.equal(JSON.stringify(result).includes('test-hidden'), false)
})
