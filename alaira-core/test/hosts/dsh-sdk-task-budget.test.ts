/** Per-task input-token budget of the DSH SDK evaluator against the scripted runtime. No model and no DeepSeek Harness. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from '../harness.ts'
import { DshSdkTaskEvaluator, TASK_TOKEN_BUDGET_STOP, type DshSdkEvaluatorOptions } from '../../src/hosts/dsh-sdk/index.ts'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import type { ModelDriverPort } from '../../src/tasks/ports.ts'

const fake = fileURLToPath(new URL('./fake-dsh.mjs', import.meta.url))
const noDelegationPatch = fileURLToPath(new URL('../../hosts-patches/evaluation-no-delegation.cordis.patch.yml', import.meta.url))
const driver: ModelDriverPort = {
  metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } },
}
const authority = () => ({ signal: new AbortController().signal, alive: () => true })
const request = { provider: 'local', model: 'fixture-model', maxTokens: 128 }
const textTask = parseTaskManifest({
  suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'sdk-json', version: '1.0.0', title: 'Reply with status JSON', modality: 'text',
  input: { instructions: 'Reply with {"status":"ok"} and nothing else.', fixtures: {} },
  verifier: { kind: 'json-subset', expected: { status: 'ok' } },
  limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
  metric: { name: 'subset-match', unit: 'ratio' },
  requires: ['text'],
}, 'inline-sdk-budget')

async function options(extra: Partial<DshSdkEvaluatorOptions> = {}): Promise<DshSdkEvaluatorOptions> {
  const workRoot = await mkdtemp(join(tmpdir(), 'alaira-dsh-budget-'))
  onTestFinished(() => rm(workRoot, { recursive: true, force: true }))
  return {
    launch: { nodePath: process.execPath, dshBin: fake, env: { ...process.env, FAKE_DSH_SCRIPT: JSON.stringify({ toolStep: true, text: '{"status":"ok"}' }) } },
    workRoot, noDelegationPatch, timeouts: { initializeMs: 20_000, requestMs: 20_000 }, ...extra,
  }
}

it('stops a task past its input-token budget before the next model call and reports a model fail', async () => {
  // The tool step meters 8 uncached + 3 cache-write input tokens and asks for a tool, so another call would follow.
  const sut = new DshSdkTaskEvaluator(await options({ taskTokenBudget: 10 }))
  let captured = false
  const result = await sut.evaluate(textTask, driver, request, authority(), { onArtifact: () => { captured = true } })
  expect(result.verification).toMatchObject({ status: 'fail', detail: TASK_TOKEN_BUDGET_STOP, metricValue: 0, checks: [] })
  expect(result.cost).toEqual({ unit: 'tokens', total: 14, modelCalls: 1, complete: true })
  expect(result.usage).toEqual({ inputTokens: 11, outputTokens: 3 })
  expect(result.executionComplete).toBe(false)
  expect(result.metering?.attempts.map(attempt => attempt.finishReason)).toEqual(['tool-calls'])
  expect(result.policyAudit).toBeUndefined()
  expect(captured).toBe(false)
})

it('lets a final answer settle even when it crosses the budget, since no further call follows', async () => {
  const sut = new DshSdkTaskEvaluator(await options({ taskTokenBudget: 11 }))
  const result = await sut.evaluate(textTask, driver, request, authority())
  expect(result.verification.status).toBe('pass')
  expect(result.cost).toEqual({ unit: 'tokens', total: 32, modelCalls: 2, complete: true })
})

it('enters the fingerprint only when set and rejects an invalid budget', async () => {
  const base = await options()
  const unset = new DshSdkTaskEvaluator(base)
  expect(unset.taskTokenBudget).toBeUndefined()
  const set = new DshSdkTaskEvaluator({ ...base, taskTokenBudget: 50_000 })
  expect(set.taskTokenBudget).toBe(50_000)
  expect(set.fingerprint()).not.toBe(unset.fingerprint())
  for (const invalid of [0, -1, 1.5]) expect(() => new DshSdkTaskEvaluator({ ...base, taskTokenBudget: invalid })).toThrow('taskTokenBudget')
  // Without a budget the same scripted turn runs to its answer.
  expect((await unset.evaluate(textTask, driver, request, authority())).verification.status).toBe('pass')
})

/** An isolated audited evaluator over the fake DSH: the host enforces the budget and the session stays auditable. */
async function isolated(script: object, taskTokenBudget?: number): Promise<DshSdkTaskEvaluator> {
  const workRoot = await mkdtemp(join(tmpdir(), 'alaira-dsh-budget-audited-'))
  onTestFinished(() => rm(workRoot, { recursive: true, force: true }))
  return new DshSdkTaskEvaluator({
    launch: { nodePath: process.execPath, dshBin: fake, env: { ...process.env, FAKE_DSH_SCRIPT: JSON.stringify(script) } },
    workRoot, timeouts: { initializeMs: 20_000, requestMs: 20_000 },
    isolatedAudit: { auditModule: fake, policyModule: fake, lockedBridge: fake, sdkServer: fake, revision: 'fixture', maxRecords: 100 },
    ...(taskTokenBudget === undefined ? {} : { taskTokenBudget }),
  })
}
const audit = { state: 'complete', violations: 0 }

it('keeps the policy audit of a task the audited host stopped at its budget', async () => {
  const sut = await isolated({ toolStep: true, hostBudgetStop: true, audit }, 10)
  const result = await sut.evaluate(textTask, driver, request, authority())
  expect(result.verification).toMatchObject({ status: 'fail', detail: TASK_TOKEN_BUDGET_STOP, metricValue: 0, checks: [] })
  expect(result.policyAudit).toEqual(audit)
  expect(result.cost).toEqual({ unit: 'tokens', total: 14, modelCalls: 1, complete: true })
  expect(result.executionComplete).toBe(false)
})

it('fails an audited task when the host dispatches a model request past the budget', async () => {
  const sut = await isolated({ toolStep: true, text: '{"status":"ok"}', audit }, 10)
  await expect(sut.evaluate(textTask, driver, request, authority())).rejects.toThrow('dispatched a model request past the input-token budget')
})

it('refuses a host budget stop that the runtime did not request', async () => {
  const sut = await isolated({ toolStep: true, hostBudgetStop: true, audit })
  await expect(sut.evaluate(textTask, driver, request, authority())).rejects.toThrow('turn did not complete (aborted)')
})

it('refuses a host budget stop that the runtime count does not confirm', async () => {
  // The tool step meters 11 input tokens, within a budget of 50: a stop at that point was not the budget's.
  const sut = await isolated({ toolStep: true, hostBudgetStop: true, audit }, 50)
  await expect(sut.evaluate(textTask, driver, request, authority())).rejects.toThrow('turn did not complete (aborted)')
})
