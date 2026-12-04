import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import { evaluateTaskInVerifierChild } from '../../src/tasks/verifier-child-runner.ts'
import { classifyError, classifyResult } from '../../src/evals/classify.ts'
import type { TaskResult } from '../../src/tasks/types.ts'

function result(status: TaskResult['status'], detail: string | null = null, checks: TaskResult['checks'] = []): TaskResult {
  return {
    taskId: 'fixture-task', taskVersion: '1.0.0', manifestHash: 'a'.repeat(64), inputHash: 'b'.repeat(64),
    artifactHash: null, evidenceKind: 'synthetic', baseline: false, status, detail, checks, metric: null, metricValue: null,
  }
}

test('classifies verifier outcomes according to rows 4 through 8', () => {
  assert.deepEqual(classifyResult(result('unsupported')), { outcome: 'infra_error', reason: 'unsupported' })
  assert.deepEqual(classifyResult(result('error', 'Verifier child exited with code 9')), { outcome: 'infra_error', reason: 'verifier-child' })
  assert.deepEqual(classifyResult(result('error', 'INVALID_JSON: malformed')), { outcome: 'fail', reason: 'invalid-answer' })
  assert.deepEqual(classifyResult(result('error', 'Verifier child detail', [{ id: 'x', status: 'error', detail: null }])), { outcome: 'fail', reason: 'invalid-answer' })
  assert.deepEqual(classifyResult(result('fail')), { outcome: 'fail', reason: 'checks-failed' })
  const passed = classifyResult(result('pass'))
  assert.deepEqual(passed, { outcome: 'pass', reason: 'checks-passed' })
  assert.ok(Object.isFrozen(passed))
})

test('classifies nested timeout, incomplete turns, and other errors in precedence order', () => {
  const timeout = new Error('outer', { cause: Object.assign(new Error('timed out'), { name: 'TimeoutError' }) })
  assert.deepEqual(classifyError(timeout), { outcome: 'fail', reason: 'turn-timeout' })
  assert.deepEqual(classifyError(new Error('dsh-sdk: turn did not complete (length)')), { outcome: 'fail', reason: 'turn-incomplete' })
  assert.deepEqual(classifyError(new Error('outer', { cause: new Error('dsh-sdk: turn did not complete (missing reason)') })), { outcome: 'fail', reason: 'turn-incomplete' })
  assert.deepEqual(classifyError(new Error('operator cancelled', { cause: Object.assign(new Error('not a timeout'), { name: 'AbortError' }) })), { outcome: 'infra_error', reason: 'evaluator-error' })
  assert.deepEqual(classifyError(new Error('other')), { outcome: 'infra_error', reason: 'evaluator-error' })
})

test('bounds cause traversal and handles cyclic causes', () => {
  const root = new Error('root')
  let current = root
  for (let i = 0; i < 8; i++) {
    const next = new Error('nested')
    Object.defineProperty(current, 'cause', { value: next })
    current = next
  }
  Object.defineProperty(current, 'cause', { value: Object.assign(new Error('late'), { name: 'TimeoutError' }) })
  assert.deepEqual(classifyError(root), { outcome: 'infra_error', reason: 'evaluator-error' })

  const cyclic = new Error('cycle')
  Object.defineProperty(cyclic, 'cause', { value: cyclic })
  assert.deepEqual(classifyError(cyclic), { outcome: 'infra_error', reason: 'evaluator-error' })
})

test('integrates real invalid JSON and missing child failures using constructed tasks', async () => {
  const jsonTask = parseTaskManifest({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'fixture-json', version: '1.0.0', title: 'JSON fixture',
    modality: 'text', input: { fixtures: {} }, verifier: { kind: 'json-subset', expected: { ok: true } },
  }, 'constructed-json-fixture')
  const invalidJson = await evaluateTaskInVerifierChild(jsonTask, { text: 'not json' })
  assert.equal(invalidJson.status, 'error')
  assert.deepEqual(classifyResult(invalidJson), { outcome: 'fail', reason: 'invalid-answer' })

  const childMissing = await evaluateTaskInVerifierChild(jsonTask, { text: '{"ok":true}' }, {
    childModule: new URL('./fixtures/does-not-exist.mjs', import.meta.url).pathname,
    timeoutMs: 2_000,
  })
  assert.equal(childMissing.status, 'error')
  assert.deepEqual(classifyResult(childMissing), { outcome: 'infra_error', reason: 'verifier-child' })
})
