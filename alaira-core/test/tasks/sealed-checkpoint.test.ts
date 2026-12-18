/** Test the service with its real SQLite budget, without a runtime or model. */
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, onTestFinished } from '../harness.ts'
import { campaignCatalog } from '../fixtures/eval-tasks.ts'
import { splitTaskCatalog } from '../../src/tasks/partitions.ts'
import { SealedCheckpointRunner, SealedCheckpointEvaluationError, sealedTaskRefDigest } from '../../src/tasks/sealed-runner.ts'
import type { AuditReaderPort, EvaluationRequestPort, ModelDriverPort, TaskEvaluationResultPort, TaskEvaluatorPort } from '../../src/tasks/ports.ts'

const split = splitTaskCatalog(campaignCatalog, { seed: 'sealed-checkpoint-fixture' })
const checkpoint = { id: 'one', taskRefDigest: sealedTaskRefDigest(split.sealed.tasks[0]!) }
const request = { provider: 'fixture', model: 'local' }
const driver: ModelDriverPort = { metadata: { apiVersion: 1, id: 'fixture', kind: 'model',
  tools: 'declarative', implementation: { name: 'fixture', version: '1' } } }
const cost = { unit: 'tokens' as const, total: 10, modelCalls: 1, complete: true }
const passed = () => ({ cost, verification: { status: 'pass' } as TaskEvaluationResultPort['verification'] })
const authority = (signal = new AbortController().signal) => ({ signal, alive: () => !signal.aborted })

async function fixture(port: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort>, audit: AuditReaderPort = { read: async () => [] }) {
  const temp = await mkdtemp(join(tmpdir(), 'sealed-snapshot-'))
  onTestFinished(() => rm(temp, { recursive: true, force: true }))
  const options = { split, nSl: 1, checkpoints: [{ ...checkpoint }], repetitions: 2, statePath: join(temp, 'budget.sqlite') }
  const runner = new SealedCheckpointRunner(campaignCatalog, port, audit, options)
  onTestFinished(() => runner.close())
  return { runner, options }
}

it('fixes registration and request before asynchronous identity resolution', async () => {
  const seen: unknown[] = []
  const { runner, options } = await fixture({
    fingerprint: () => 'a'.repeat(64),
    async evaluate(_definition, _driver, req) { seen.push({ ...req, messages: structuredClone(req.messages) }); return passed() },
  })
  const mutable = { ...request, messages: [{ text: 'original' }] }
  const pending = runner.runCheckpoint(checkpoint.id, {
    ...driver, async resolveNativeModelIdentity() { return undefined },
  }, mutable, authority())
  options.repetitions = 1
  options.checkpoints[0]!.id = 'changed'
  mutable.model = 'changed'
  mutable.messages[0]!.text = 'changed'
  const result = await pending
  expect(seen).toEqual(Array.from({ length: 2 }, () => ({ ...request, messages: [{ text: 'original' }] })))
  expect(result.cost.total).toBe(20)
  expect(runner.listPreregisteredCheckpoints()).toEqual([checkpoint])
  expect(runner.readCheckpoint(checkpoint.id).result).toEqual(result)
})

it('accepts a request without optional messages and captures the status before the post-run identity check', async () => {
  let last: TaskEvaluationResultPort['verification'] | undefined
  const { runner } = await fixture({
    fingerprint: () => 'a'.repeat(64),
    async evaluate() { const result = passed(); last = result.verification; return result },
  })
  const result = await runner.runCheckpoint(checkpoint.id, { ...driver, async resolveNativeModelIdentity() {
    if (last) Object.assign(last, { status: 'fail' })
    return undefined
  } }, request, authority())
  expect(result.outcomes).toEqual([{ repetition: 1, status: 'pass', score: 1 }, { repetition: 2, status: 'pass', score: 1 }])
  expect(runner.readCheckpoint(checkpoint.id).result).toEqual(result)
})

it.each(['before dispatch', 'during final audit', 'evaluator drift'] as const)('does not publish a completed sealed receipt after %s', async mode => {
  const controller = new AbortController()
  let calls = 0, audits = 0
  let digest = 'a'.repeat(64)
  const { runner } = await fixture({
    fingerprint: () => digest,
    async evaluate() { calls++; if (mode === 'evaluator drift') digest = 'b'.repeat(64); return passed() },
  }, { async read() {
    audits++
    if (mode === 'before dispatch' && audits === 1 || mode === 'during final audit' && audits === 2) controller.abort()
    return []
  } })
  const req = { ...request, messages: [] }
  const caught = await runner.runCheckpoint(checkpoint.id, driver, req, authority(controller.signal)).catch((error: unknown) => error)
  expect(caught).toBeInstanceOf(SealedCheckpointEvaluationError)
  expect(calls).toBe(mode === 'before dispatch' ? 0 : mode === 'during final audit' ? 2 : 1)
  expect(() => runner.readCheckpoint(checkpoint.id)).toThrow('trusted completed observations are unavailable')
  const failure = runner.readFailureReceipt(checkpoint.id).failure
  expect(failure.cost.total).toBe(calls * 10)
  expect(failure.comparison.evaluatorDigest).toBe('a'.repeat(64))
  expect(failure.failureCode).toBe(mode === 'evaluator drift' ? 'BACKEND_DRIFT' : 'EVALUATION_FAILED')
  await expect(runner.runCheckpoint(checkpoint.id, driver, req, authority())).rejects.toThrow('already consumed')
})

it('requires a preregistered rollback policy per check and refuses reversing the checkpoint pair', async () => {
  const { sealedRegressionPolicyDigest, applySealedRegression } = await import('../../src/loop/sealed-regression.ts')
  const { runner, options } = await fixture({ fingerprint: () => 'a'.repeat(64), async evaluate() { return passed() } })
  const check = { id: 'compare', baselineCheckpointId: 'one', candidateCheckpointId: 'two' }
  const suite = campaignCatalog.hash
  const digest = sealedRegressionPolicyDigest(check, suite)
  const sibling = sealedRegressionPolicyDigest({ ...check, id: 'compare-again' }, suite)
  expect(() => runner.assertDecisionPolicy(digest)).toThrow('decision policy was not preregistered')
  const port = { fingerprint: () => 'a'.repeat(64), async evaluate() { return passed() } }
  const bound = new SealedCheckpointRunner(campaignCatalog, port, { read: async () => [] }, {
    ...options, statePath: options.statePath + '.paired', decisionPolicyDigests: [digest, sibling], nSl: 2,
    checkpoints: [checkpoint,{ ...checkpoint, id: 'two' }],
  })
  onTestFinished(() => bound.close())
  // Every registered check is accepted on the same runner, as a host with several checks binds them.
  bound.assertDecisionPolicy(digest)
  bound.assertDecisionPolicy(sibling)
  expect(() => bound.assertDecisionPolicy(sealedRegressionPolicyDigest({ ...check, id: 'unregistered' }, suite)))
    .toThrow('decision policy was not preregistered')
  // A duplicated or malformed registration is refused before any budget is opened.
  for (const decisionPolicyDigests of [[digest, digest], ['not-a-digest']]) {
    expect(() => new SealedCheckpointRunner(campaignCatalog, port, { read: async () => [] }, {
      ...options, statePath: options.statePath + '.invalid', decisionPolicyDigests, nSl: 2,
      checkpoints: [checkpoint,{ ...checkpoint, id: 'two' }],
    })).toThrow('Invalid registered sealed decision policy digests')
  }
  const reversed = { ...check, baselineCheckpointId: 'two', candidateCheckpointId: 'one' }
  expect(digest).not.toBe(sealedRegressionPolicyDigest(reversed, suite))
  expect(digest).not.toBe(sealedRegressionPolicyDigest(check, '0'.repeat(64)))
  // The other dependencies have no role until the fixed pair and both receipts are validated.
  const unused = new Proxy({}, { get() { throw new Error('Unexpected rollback adapter use') } })
  type Args = Parameters<typeof applySealedRegression>
  const apply = (pair: typeof check) => applySealedRegression(pair, bound, unused as Args[2], unused as Args[3], unused as Args[4], suite)
  await expect(apply(reversed)).rejects.toThrow('decision policy was not preregistered')
  await expect(apply(check)).rejects.toThrow('trusted completed observations are unavailable')
})

it('retains known usage but does not certify positive tokens with no reported model calls', async () => {
  const { runner } = await fixture({
    fingerprint: () => 'a'.repeat(64),
    async evaluate() { const result=passed(); return { ...result,cost:{ ...result.cost,modelCalls:0 } } },
  })
  const measured=await runner.runCheckpoint(checkpoint.id,driver,request,authority())
  expect(measured.cost).toEqual({unit:'tokens',total:20,modelCalls:0,complete:false})
  expect(measured.executions.completed).toBe(2)
  expect(runner.readCheckpoint(checkpoint.id).result.cost).toEqual(measured.cost)
})

it.each([[-2,0],[Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER]] as const)(
  'retains a safe incomplete token lower bound after unusable total %s', async ([total,lowerBound]) => {
    const { runner } = await fixture({
      fingerprint: () => 'a'.repeat(64),
      async evaluate() { const result=passed(); return { ...result,cost:{ ...result.cost,total } } },
    })
    const measured=await runner.runCheckpoint(checkpoint.id,driver,request,authority())
    expect(measured.cost).toEqual({unit:'tokens',total:lowerBound,modelCalls:2,complete:false})
    expect(runner.readCheckpoint(checkpoint.id).result.cost).toEqual(measured.cost)
  },
)
