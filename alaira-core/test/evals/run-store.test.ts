import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { FileArtifactStore, SqliteEvalRunStore } from '../../src/evals/run-store.ts'
import type { ExecutionKey, ExecutionRecord } from '../../src/evals/types.ts'
import { hashValue } from '../../src/tasks/canonical.ts'

const key: ExecutionKey = { runId: 'run', variantKey: 'variant', taskId: 'case', taskVersion: '1.0.0', repetition: 1 }
const digest = 'a'.repeat(64)

function record(attempt = 0, outcome: ExecutionRecord['outcome'] = 'pass'): ExecutionRecord {
  return {
    key, outcome, reason: outcome === 'pass' ? 'checks-passed' : 'evaluator-error',
    cost: { unit: 'tokens', total: 7, modelCalls: 1, complete: true },
    usage: { inputTokens: 4, outputTokens: 3 }, failedChecks: [], wallMs: 125, abandonedAttempts: attempt,
  }
}

type JudgeBillingRecord = ExecutionRecord & { readonly judgeBilledUsd?: number, readonly judgeBillingComplete?: boolean }

function fixture(context: TestContext): string {
  const root = mkdtempSync(join(tmpdir(), 'alaira-product-store-'))
  context.after(() => rmSync(root, { force: true, recursive: true }))
  return root
}

test('reservations survive interruption, fence stale settlements, and bind the run to its context', context => {
  const path = join(fixture(context), 'evals.sqlite')
  const first = new SqliteEvalRunStore(path)
  try {
    first.openRun(key.runId, digest)
    assert.equal(first.reserve(key).abandonedAttempts, 0)
    assert.equal(first.get(key), null)
  } finally { first.close() }

  const resumed = new SqliteEvalRunStore(path)
  try {
    resumed.openRun(key.runId, digest)
    assert.throws(() => resumed.openRun(key.runId, 'b'.repeat(64)), /differs/)
    assert.equal(resumed.reserve(key).abandonedAttempts, 1)
    assert.throws(() => resumed.settle(record()), /stale/)
    resumed.settle(record(1))
    assert.throws(() => resumed.settle(record(1)), /settled/)
    assert.throws(() => resumed.reserve(key), /settled/)
    assert.throws(() => resumed.reopen(key), /infrastructure/)
    assert.equal(resumed.countTestQuery(digest, key.runId), 1)
    assert.equal(resumed.countTestQuery(digest, key.runId), 1)
  } finally { resumed.close() }

  const verified = new SqliteEvalRunStore(path)
  try { assert.deepEqual(verified.list(key.runId), [record(1)]) }
  finally { verified.close() }
})

test('only an infrastructure error reopens and costs from abandoned attempts remain marked', context => {
  const store = new SqliteEvalRunStore(join(fixture(context), 'evals.sqlite'))
  try {
    store.openRun(key.runId, digest)
    store.reserve(key)
    store.settle(record(0, 'infra_error'))
    store.reopen(key)
    assert.throws(() => store.reopen(key), /infrastructure/)
    assert.equal(store.get(key), null)
    assert.equal(store.reserve(key).abandonedAttempts, 1)
    store.settle(record(1))
    assert.deepEqual(store.get(key), record(1))
  } finally { store.close() }
})

test('invalid and foreign database rows fail closed', context => {
  const root = fixture(context)
  const nonEval = join(root, 'other.sqlite')
  const foreign = new DatabaseSync(nonEval)
  foreign.exec('CREATE TABLE other (id INTEGER)')
  foreign.close()
  assert.throws(() => new SqliteEvalRunStore(nonEval), /different application/)

  const path = join(root, 'evals.sqlite')
  const store = new SqliteEvalRunStore(path)
  try {
    store.openRun(key.runId, digest)
    store.reserve(key)
    store.settle(record())
    const tamper = new DatabaseSync(path)
    try { tamper.exec("UPDATE executions SET record='{}'") }
    finally { tamper.close() }
    assert.throws(() => store.list(key.runId))
  } finally { store.close() }
})

test('artifact storage checks the content, reads repeat writes, and detects tampering', context => {
  const root = fixture(context)
  const store = new FileArtifactStore(root)
  const artifact = { text: 'output' }
  const hash = hashValue(artifact)
  assert.equal(store.get(hash), null)
  assert.throws(() => store.put(hash, { text: 'false' }), /supplied hash/)
  store.put(hash, artifact)
  store.put(hash, artifact)
  assert.deepEqual(store.get(hash), artifact)
  assert.ok(Object.isFrozen(store.get(hash)))
  writeFileSync(join(root, hash + '.json'), JSON.stringify({ text: 'manipulated' }))
  assert.throws(() => store.get(hash), /does not match/)
})

test('artifact storage retains a deleted fixture and requires accompanying files', context => {
  const store = new FileArtifactStore(fixture(context))
  const artifact = { files: { 'result.txt': 'ok' }, deletedFiles: ['starter.txt'] }
  const hash = hashValue(artifact)
  store.put(hash, artifact)
  assert.deepEqual(store.get(hash), artifact)
  assert.throws(() => store.put(hash, { deletedFiles: ['starter.txt'] }))
})

test('database refuses a symbolic link', context => {
  const root = fixture(context)
  const regular = join(root, 'db')
  const link = join(root, 'link')
  writeFileSync(regular, '')
  try { symlinkSync(regular, link, 'file') }
  catch (error) {
    if (error instanceof Error && 'code' in error && ['EPERM', 'EACCES'].includes(String(error.code))) {
      context.skip('Host does not allow symbolic link creation')
      return
    }
    throw error
  }
  assert.throws(() => new SqliteEvalRunStore(link), /regular/)
})

test('preserves provider billing when storing and judging an execution', context => {
  const store = new SqliteEvalRunStore(join(fixture(context), 'evals.sqlite'))
  try {
    store.openRun(key.runId, digest)
    store.reserve(key)
    const pending: ExecutionRecord = { ...record(), outcome: 'unknown', reason: 'judge-pending', billedUsd: 0.0042 }
    store.settle(pending)
    assert.equal(store.get(key)?.billedUsd, 0.0042)
    const judged: ExecutionRecord = {
      ...pending, outcome: 'pass', reason: 'judge-correct',
      judge: { verdict: 'correct', explanation: 'supported' },
    }
    assert.throws(() => store.resolveJudgement({ ...judged, billedUsd: 0.0001 }), /transition/)
    store.resolveJudgement(judged)
    assert.equal(store.get(key)?.billedUsd, 0.0042)
  } finally { store.close() }
})

test('keeps previously observed judge cost monotonic through judgement resolution', context => {
  const store = new SqliteEvalRunStore(join(fixture(context), 'evals.sqlite'))
  try {
    store.openRun(key.runId, digest)
    store.reserve(key)
    const judgeCost = { unit: 'tokens' as const, total: 20, modelCalls: 2, complete: false }
    const pending: ExecutionRecord = { ...record(), outcome: 'unknown', reason: 'judge-pending', judgeCost }
    store.settle(pending)
    const judged: ExecutionRecord = {
      ...pending, outcome: 'pass', reason: 'judge-correct',
      judge: { verdict: 'correct', explanation: 'supported' },
    }
    const withoutJudgeCost = Object.fromEntries(Object.entries(judged).filter(([name]) => name !== 'judgeCost')) as ExecutionRecord
    const regressions: readonly ExecutionRecord[] = [
      withoutJudgeCost,
      { ...judged, judgeCost: { ...judgeCost, total: 19 } },
      { ...judged, judgeCost: { ...judgeCost, modelCalls: 1 } },
      { ...judged, judgeCost: { ...judgeCost, complete: true } },
    ]
    for (const regression of regressions) {
      assert.throws(() => store.resolveJudgement(regression), /Invalid judgement transition/)
      assert.deepEqual(store.get(key)?.judgeCost, judgeCost)
      assert.equal(store.get(key)?.reason, 'judge-pending')
    }

    const advanced: ExecutionRecord = {
      ...judged,
      judgeCost: { unit: 'tokens', total: 24, modelCalls: 3, complete: false },
    }
    store.resolveJudgement(advanced)
    assert.deepEqual(store.get(key)?.judgeCost, advanced.judgeCost)
    assert.equal(store.get(key)?.reason, 'judge-correct')
  } finally { store.close() }
})

test('keeps judge USD billing monotonic through SQLite judgement resolution', context => {
  const store = new SqliteEvalRunStore(join(fixture(context), 'evals.sqlite'))
  try {
    store.openRun(key.runId, digest)
    store.reserve(key)
    const judgeCost = { unit: 'tokens' as const, total: 24, modelCalls: 2, complete: false }
    const pending = {
      ...record(), outcome: 'unknown' as const, reason: 'judge-pending',
      judgeCost, judgeBilledUsd: 0.02, judgeBillingComplete: false,
    } as JudgeBillingRecord
    store.settle(pending)
    const judged = { ...pending, outcome: 'pass' as const, reason: 'judge-correct',
      judge: { verdict: 'correct' as const, explanation: 'supported' } }
    const { judgeBilledUsd: omittedBilledUsd, ...withoutBilling } = judged
    void omittedBilledUsd
    const regressions: readonly ExecutionRecord[] = [
      withoutBilling,
      { ...judged, judgeBilledUsd: 0.01 } as JudgeBillingRecord,
      { ...judged, judgeBillingComplete: true } as JudgeBillingRecord,
    ]
    for (const regression of regressions) {
      assert.throws(() => store.resolveJudgement(regression), /Invalid judgement transition/)
      const saved = store.get(key) as JudgeBillingRecord | null
      assert.equal(saved?.judgeBilledUsd, 0.02)
      assert.equal(saved?.judgeBillingComplete, false)
      assert.deepEqual(saved?.judgeCost, judgeCost)
    }
  } finally { store.close() }
})

test('does not mark billing complete when the prior zero-call judge cost was already incomplete', context => {
  const store = new SqliteEvalRunStore(join(fixture(context), 'evals.sqlite'))
  try {
    store.openRun(key.runId, digest)
    store.reserve(key)
    const judgeCost = { unit: 'tokens' as const, total: 0, modelCalls: 0, complete: false }
    const pending: ExecutionRecord = {
      ...record(), outcome: 'unknown', reason: 'judge-pending', judgeCost,
    }
    store.settle(pending)
    const judged = {
      ...pending, outcome: 'pass' as const, reason: 'judge-correct',
      judge: { verdict: 'correct' as const, explanation: 'supported' },
      judgeCost: { unit: 'tokens' as const, total: 10, modelCalls: 1, complete: false },
      judgeBilledUsd: 0.03, judgeBillingComplete: true,
    } as JudgeBillingRecord
    assert.throws(() => store.resolveJudgement(judged))
    const saved = store.get(key) as JudgeBillingRecord | null
    assert.deepEqual(saved?.judgeCost, judgeCost)
    assert.equal(saved?.reason, 'judge-pending')
    assert.equal(Object.hasOwn(saved ?? {}, 'judgeBilledUsd'), false)
    assert.equal(Object.hasOwn(saved ?? {}, 'judgeBillingComplete'), false)
  } finally { store.close() }
})

test('does not reopen a judge-failed row with billed evidence and still permits judgement resolution', context => {
  const store = new SqliteEvalRunStore(join(fixture(context), 'evals.sqlite'))
  try {
    store.openRun(key.runId, digest)
    store.reserve(key)
    const judgeCost = { unit: 'tokens' as const, total: 12, modelCalls: 1, complete: false }
    const failed: JudgeBillingRecord = {
      ...record(0, 'infra_error'), reason: 'judge-failed', judgeCost,
      judgeBilledUsd: 0.02, judgeBillingComplete: false,
    }
    store.settle(failed)
    assert.throws(() => store.reopen(key))
    assert.deepEqual(store.get(key), failed)

    const resolved: JudgeBillingRecord = {
      ...failed, outcome: 'pass', reason: 'judge-correct',
      judge: { verdict: 'correct', explanation: 'Supported by evidence.' },
      judgeCost: { unit: 'tokens', total: 24, modelCalls: 2, complete: false },
      judgeBilledUsd: 0.05, judgeBillingComplete: false,
    }
    store.resolveJudgement(resolved)
    assert.deepEqual(store.get(key), resolved)
  } finally { store.close() }
})
