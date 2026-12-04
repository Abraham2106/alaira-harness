import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { steppingClock } from '../../src/stores/clock.ts'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import { evaluateTask } from '../../src/tasks/runner.ts'
import type { TaskDefinition } from '../../src/tasks/types.ts'
import { FileArtifactStore, SqliteEvalRunStore } from '../../src/evals/run-store.ts'
import { runProductEval, type RunPlan, type RunnerDeps } from '../../src/evals/runner.ts'
import type { ProductEvaluator } from '../../src/evals/ports.ts'
import type { ProductCase, ProductSuite, RunContext } from '../../src/evals/types.ts'

function productCase(id: string, split: 'test' | 'dev'): ProductCase {
  return {
    meta: {
      format: 'alaira-product-case', formatVersion: 1, taskId: id, taskVersion: '1.0.0',
      family: 'F1', category: 'typical', split, critical: false, smoke: split === 'dev',
      groupId: id, origin: 'authored', status: 'draft', author: 'agent:test',
    },
    task: parseTaskManifest({
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id, version: '1.0.0',
      title: 'Synthetic example', modality: 'text',
      input: { instructions: 'Respond with OK', fixtures: {} },
      verifier: { kind: 'exact-text', expected: 'OK' }, requires: ['text'],
    }, 'synthetic-runner'),
  }
}

const context: RunContext = {
  runId: 'test-run', suiteHash: 'a'.repeat(64), policyHash: 'b'.repeat(64), subjectDigest: 'c'.repeat(64),
  profileDigest: 'd'.repeat(64), evaluatorFingerprint: 'e'.repeat(64), hostDigest: 'f'.repeat(64),
  judgeCalibrated: false,
}
const suite: ProductSuite = {
  cases: [productCase('a', 'test'), productCase('b', 'test'), productCase('c', 'dev')],
  rubrics: [], suiteHash: context.suiteHash, policyHash: context.policyHash,
  policy: { version: 1, status: 'draft', repetitions: 2, total: { floor: 0.8, mode: 'point' }, families: [],
    maxUnknownRate: 0.05, smokeMinPassed: 1 },
}
const plan: RunPlan = {
  context, suite, split: 'test', onlySmoke: false, phase: 'execute', patches: ['/profile.patch'],
  variant: { key: 'local-1', provider: 'local', model: 'scripted', maxTokens: 48, pricing: { kind: 'local' } },
}
const metered = { unit: 'tokens' as const, total: 5, modelCalls: 1, complete: true }

function root(context: TestContext): string {
  const directory = mkdtempSync(join(tmpdir(), 'alaira-runner-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

function deps(directory: string, authority: AbortController, evaluator: ProductEvaluator): RunnerDeps {
  return {
    evaluator, store: new SqliteEvalRunStore(join(directory, 'evals.sqlite')),
    artifacts: new FileArtifactStore(join(directory, 'artifacts')),
    clock: steppingClock('2026-11-01T00:00:00.000Z', 23),
    driver: {
      metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } },
    },
    authority: { signal: authority.signal, alive: () => true },
  }
}

async function passing(definition: TaskDefinition) {
  return { verification: await evaluateTask(definition, { text: 'OK' }), cost: metered,
    usage: { inputTokens: 3, outputTokens: 2 } }
}

test('resumes an interrupted batch from SQLite with one durable result per planned key', async t => {
  const directory = root(t)
  const abort = new AbortController()
  const attempts: string[] = []
  const scripted: ProductEvaluator = {
    fingerprint: () => 'scripted',
    async evaluate(definition, _driver, request, _authority, options) {
      attempts.push(definition.manifest.id)
      assert.deepEqual(request, { provider: 'local', model: 'scripted', maxTokens: 48 })
      assert.deepEqual(options?.patches, ['/profile.patch'])
      options?.onArtifact?.({ text: 'OK' })
      if (attempts.length === 2) abort.abort(new Error('planted interruption'))
      return passing(definition)
    },
  }
  const first = deps(directory, abort, scripted)
  try {
    await assert.rejects(runProductEval(first, plan), /planted interruption/)
    assert.equal(first.store.list(context.runId).length, 1)
  } finally { first.store.close() }
  const resumed = deps(directory, new AbortController(), scripted)
  try {
    const output = await runProductEval(resumed, plan)
    assert.deepEqual(attempts, ['a', 'a', 'a', 'b', 'b'])
    assert.deepEqual(output.map(row => [row.key.taskId, row.key.repetition, row.abandonedAttempts]), [
      ['a', 1, 0], ['a', 2, 1], ['b', 1, 0], ['b', 2, 0],
    ])
    assert.ok(output.every(row => row.outcome === 'pass' && row.wallMs === 23 && row.artifactHash !== undefined))
    const persisted = resumed.store.list(context.runId)
    assert.deepEqual(output, persisted)
    assert.deepEqual(await runProductEval(resumed, plan), persisted)
    assert.equal(attempts.length, 5)
    assert.equal(resumed.store.countTestQuery(suite.suiteHash, context.runId), 1)
  } finally { resumed.store.close() }
})

test('preserves a cost-bearing error, reopens infrastructure only once per invocation, and counts abandonment', async t => {
  let remainingFailures = 1
  const evaluator: ProductEvaluator = {
    fingerprint: () => 'scripted',
    async evaluate(definition) {
      if (remainingFailures > 0) {
        remainingFailures--
        throw Object.assign(new Error('planted infrastructure error'), { cost: metered })
      }
      return passing(definition)
    },
  }
  const env = deps(root(t), new AbortController(), evaluator)
  try {
    const first = await runProductEval(env, plan)
    assert.equal(first[0]?.outcome, 'infra_error')
    assert.deepEqual(first[0]?.cost, metered)
    const second = await runProductEval(env, plan)
    assert.ok(second.every(row => row.outcome === 'pass'))
    assert.equal(second[0]?.abandonedAttempts, 1)
    await assert.rejects(runProductEval(env, { ...plan, onlySmoke: true }), /Smoke runs require dev/)
  } finally { env.store.close() }
})

test('preserves and persists billed USD from successful and measured-error evaluations', async t => {
  let calls = 0
  const evaluator: ProductEvaluator = {
    fingerprint: () => 'billed-usd-scripted',
    async evaluate(definition) {
      calls++
      if (calls === 1) return { ...(await passing(definition)), billedUsd: 0.0023 }
      throw Object.assign(new Error('measured provider failure'), { cost: metered, billedUsd: 0.0081 })
    },
  }
  const singleCaseSuite: ProductSuite = {
    ...suite,
    cases: [suite.cases[0]!],
    policy: { ...suite.policy, repetitions: 2 },
  }
  const integrationPlan: RunPlan = { ...plan, suite: singleCaseSuite }
  const env = deps(root(t), new AbortController(), evaluator)
  try {
    const result = await runProductEval(env, integrationPlan)
    assert.deepEqual(result.map(item => [item.outcome, item.billedUsd]), [
      ['pass', 0.0023],
      ['infra_error', 0.0081],
    ])
    assert.deepEqual(result.map(item => item.cost), [metered, metered])

    const persisted = env.store.list(context.runId)
    assert.deepEqual(persisted, result)
    assert.deepEqual(persisted.map(item => item.billedUsd), [0.0023, 0.0081])
    assert.deepEqual(persisted.map(item => item.outcome), ['pass', 'infra_error'])
  } finally { env.store.close() }
})
