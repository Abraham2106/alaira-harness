/** WP3.5: deterministic splits, campaign metrics and partition visibility boundaries. */
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AuditActorId } from '@deepseek-ai/dsh-alaira-audit'
import type { DriverId, ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { createMessage, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import {
  CampaignEvaluator,
  CampaignEvidenceStore,
  areCampaignsComparable,
  PartitionSuiteError,
  SealedCheckpointRunner,
  SealedCheckpointEvaluationError,
  SealedSuiteError,
  TaskCatalog,
  assertProposerPartitionBoundary,
  assertProposerSafePayload,
  parseTaskManifest,
  resolvePartitionTask,
  sealedTaskRefDigest,
  splitTaskCatalog,
} from '../src/index.ts'
import { ModelTaskEvaluator } from '../src/model-evaluation.ts'
import { DockerEvaluationRunner } from '../src/isolation.ts'
import { EvaluationRuns } from '../src/runs.ts'
import type { TaskDefinition } from '../src/types.ts'

function textTask(id: string, modality: 'text' | 'files', expected: string): TaskDefinition {
  if (modality === 'text') {
    return parseTaskManifest({
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id, version: '1.0.0', title: id,
      modality: 'text', input: { fixtures: {}, instructions: `Complete task ${id}.` },
      verifier: { kind: 'exact-text', expected, normalize: 'none' },
    }, `${id}.task.json`)
  }
  return parseTaskManifest({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id, version: '1.0.0', title: id,
    modality: 'files', input: { fixtures: {}, instructions: `Write out.txt to complete task ${id}.` },
    limits: { maxArtifactBytes: 256, maxFileBytes: 128, maxFiles: 4 },
    verifier: { kind: 'file-set', expected: { 'out.txt': { kind: 'text', text: expected } }, allowExtra: false },
  }, `${id}.task.json`)
}

function answer(text: string, tokens = 5): StreamChunk[] {
  return [
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: tokens, outputTokens: tokens } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

async function evaluationFixture(
  plan: readonly { task: TaskDefinition; text: string; tokens?: number }[],
  options: { readonly driftAfterFirstStream?: boolean; readonly missingUsage?: boolean } = {},
) {
  const prefix = join(tmpdir(), 'alaira-partition-'), root = await mkdtemp(prefix)
  const ctx = new Context()
  await ctx.plugin(Audit, { path: join(root, 'audit.sqlite'), maxRecords: 500 })
  const runs = new EvaluationRuns(join(root, 'runs.sqlite'))
  onTestFinished(async () => {
    runs.close()
    await ctx.fiber.dispose()
    if (!root.startsWith(prefix)) throw new Error('Refusing cleanup outside partition fixture')
    await rm(root, { recursive: true, force: true })
  })
  const runner = new DockerEvaluationRunner({
    executable: join(root, 'missing-docker'),
    image: `sha256:${'0'.repeat(64)}`,
  })
  let step = 0
  const implementation = { name: 'partition-script', version: '7.4.2' }
  const driver: ModelDriver = {
    metadata: {
      apiVersion: 1,
      id: brandString<DriverId>('partition-script'),
      kind: 'model',
      tools: 'declarative',
      implementation,
    },
    async *stream() {
      const entry = plan[step]
      step++
      if (entry === undefined) throw new Error('Scripted driver exhausted')
      if (options.driftAfterFirstStream === true && step > 1) implementation.version = '7.4.3'
      for (const chunk of answer(entry.text, entry.tokens)) {
        if (options.missingUsage && chunk.type === 'usage') continue
        yield chunk
      }
    },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
  }
  const controller = new AbortController()
  const authority = {
    actor: brandString<AuditActorId>('partition-host'),
    policy: 'partition-1',
    signal: controller.signal,
    alive: () => !controller.signal.aborted,
  }
  const request: GenerateOptions = {
    provider: 'fixture',
    model: 'fixture',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'evaluate' }] }],
  }
  const evaluator = new ModelTaskEvaluator(ctx.alairaAudit, runs, runner)
  return { ctx, evaluator, driver, authority, request, plan, root, calls: () => step }
}

function buildCatalog(): TaskCatalog {
  return TaskCatalog.from([
    textTask('pass-a', 'text', 'ok-a'),
    textTask('fail-b', 'text', 'ok-b'),
    textTask('pass-c', 'text', 'ok-c'),
    textTask('fail-d', 'text', 'ok-d'),
    textTask('pass-e', 'text', 'ok-e'),
    textTask('fail-f', 'text', 'ok-f'),
  ])
}

it('keeps unsupported tasks in the planned denominator and reports observed execution counts', async () => {
  const catalog = TaskCatalog.from([
    textTask('text-a', 'text', 'ok'), textTask('text-b', 'text', 'ok'), textTask('text-c', 'text', 'ok'),
    parseTaskManifest({
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'git-unavailable', version: '1.0.0', title: 'Git task',
      modality: 'git-snapshot', input: { fixtures: {}, instructions: 'Create a greeting file.' },
      verifier: { kind: 'git-snapshot', status: '', diff: { requiredPaths: ['greeting.txt'], forbiddenPaths: [], requiredLines: [] } },
    }),
  ])
  const split = splitTaskCatalog(catalog, { seed: 'r5-observed' })
  const plan = [...split.heldIn.tasks, ...split.heldOut.tasks]
    .filter(ref => ref.id !== 'git-unavailable')
    .map(ref => ({ task: resolvePartitionTask(catalog, ref), text: 'ok' }))
  const fixture = await evaluationFixture(plan)
  const campaign = new CampaignEvaluator(catalog, fixture.evaluator, fixture.ctx.alairaAudit, { split, repetitions: 1 })
  const result = await campaign.evaluateHeldPartitions(fixture.driver, fixture.request, fixture.authority)
  expect(split.heldIn.tasks.map(ref => ref.id)).toContain('git-unavailable')
  expect(result.heldIn.metrics.meanP).toBe(0.5)
  expect(result.executions).toEqual({ required: 3, completed: 2, withinLimits: 2, errorOrUnsupported: 1 })
})

function expectedAnswer(id: string): string {
  return id.startsWith('pass-') ? `ok-${id.slice('pass-'.length)}` : 'wrong'
}

it('requires equal host messages, model and generation plan for campaign comparison', { timeout: 30_000 }, async () => {
  const catalog = buildCatalog()
  const split = splitTaskCatalog(catalog, { seed: 'identity' })
  const plan = buildPlan(catalog, split, 1)
  const fixture = await evaluationFixture(Array.from({ length: 7 }, () => plan).flat())
  const campaign = new CampaignEvaluator(catalog, fixture.evaluator, fixture.ctx.alairaAudit, { split, repetitions: 1 })
  const baseline = await campaign.evaluateHeldPartitions(fixture.driver, fixture.request, fixture.authority)
  const repeat = await campaign.evaluateHeldPartitions(fixture.driver, structuredClone(fixture.request), fixture.authority)
  const messageChange = await campaign.evaluateHeldPartitions(fixture.driver, {
    ...fixture.request,
    messages: [createMessage({
      role: 'system',
      source: { kind: 'system-prompt' },
      content: [{ type: 'text', text: 'Candidate harness' }],
    })],
  }, fixture.authority)
  const modelChange = await campaign.evaluateHeldPartitions(fixture.driver, { ...fixture.request, model: 'another-model' }, fixture.authority)
  const planChange = await campaign.evaluateHeldPartitions(fixture.driver, { ...fixture.request, temperature: 0.7 }, fixture.authority)
  const maxTokenChange = await campaign.evaluateHeldPartitions(fixture.driver, {
    ...fixture.request,
    maxTokens: (fixture.request.maxTokens ?? 100) + 1,
  }, fixture.authority)
  const seedChange = await campaign.evaluateHeldPartitions(fixture.driver, { ...fixture.request, seed: 123 }, fixture.authority)
  // Request messages are fixed host inputs. Candidate profile patches travel separately.
  expect(areCampaignsComparable(baseline, repeat)).toBe(true)
  expect(messageChange.comparison.planDigest).not.toBe(baseline.comparison.planDigest)
  expect(areCampaignsComparable(baseline, messageChange)).toBe(false)
  expect(areCampaignsComparable(baseline, modelChange)).toBe(false)
  expect(areCampaignsComparable(baseline, planChange)).toBe(false)
  expect(areCampaignsComparable(baseline, maxTokenChange)).toBe(false)
  expect(areCampaignsComparable(baseline, seedChange)).toBe(false)
  expect(baseline.comparison.evaluatorDigest).toMatch(/^[a-f0-9]{64}$/)
  expect(campaign.toRoundMetrics(baseline).comparison).toEqual(baseline.comparison)
})

it('includes an attested local model digest in comparison identity', { timeout: 30_000 }, async () => {
  const catalog = buildCatalog()
  const split = splitTaskCatalog(catalog, { seed: 'native-model-identity' })
  const plan = buildPlan(catalog, split, 1)
  const fixture = await evaluationFixture([...plan, ...plan])
  let digest = 'a'.repeat(64)
  const driver: ModelDriver = {
    ...fixture.driver,
    async resolveNativeModelIdentity() {
      return { source: 'artifact-sha256', engine: 'fixture', digest }
    },
  }
  const campaign = new CampaignEvaluator(catalog, fixture.evaluator, fixture.ctx.alairaAudit, { split, repetitions: 1 })
  const baseline = await campaign.evaluateHeldPartitions(driver, fixture.request, fixture.authority)
  expect(baseline.comparison.nativeModelIdentity).toEqual({ source: 'artifact-sha256', engine: 'fixture', digest: 'a'.repeat(64) })
  digest = 'b'.repeat(64)
  const changed = await campaign.evaluateHeldPartitions(driver, fixture.request, fixture.authority)
  expect(areCampaignsComparable(baseline, changed)).toBe(false)
})

it('rejects a native model digest that changes inside one campaign', { timeout: 30_000 }, async () => {
  const catalog = buildCatalog()
  const split = splitTaskCatalog(catalog, { seed: 'native-model-drift' })
  const fixture = await evaluationFixture(buildPlan(catalog, split, 1))
  const driver: ModelDriver = {
    ...fixture.driver,
    async resolveNativeModelIdentity() {
      return { source: 'artifact-sha256', engine: 'fixture', digest: fixture.calls() === 0 ? 'a'.repeat(64) : 'b'.repeat(64) }
    },
  }
  const campaign = new CampaignEvaluator(catalog, fixture.evaluator, fixture.ctx.alairaAudit, { split, repetitions: 1 })
  await expect(campaign.evaluateHeldPartitions(driver, fixture.request, fixture.authority)).rejects.toMatchObject({ code: 'BACKEND_DRIFT' })
  expect(fixture.calls()).toBe(1)
})

it('retains prior work and the failed call in a campaign cost receipt', async () => {
  const catalog = buildCatalog()
  const split = splitTaskCatalog(catalog, { seed: 'failure-cost' })
  const plan = buildPlan(catalog, split, 1).slice(0, 1)
  const fixture = await evaluationFixture(plan)
  const campaign = new CampaignEvaluator(catalog, fixture.evaluator, fixture.ctx.alairaAudit, { split, repetitions: 1 })
  const failure = await campaign.evaluateHeldPartitions(fixture.driver, fixture.request, fixture.authority)
    .catch((error: unknown) => error)
  expect(failure).toMatchObject({
    name: 'CampaignEvaluationError',
    cost: { unit: 'tokens', total: 20, modelCalls: 2, complete: false },
    interruption: {
      partition: 'heldIn',
      repetition: 1,
      executions: { required: 5, errorOrUnsupported: 1 },
      comparison: {
        planDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
        modelDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
        evaluatorDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
    },
  })
})

function buildPlan(
  catalog: TaskCatalog,
  split: ReturnType<typeof splitTaskCatalog>,
  repetitions: number,
): { task: TaskDefinition; text: string; tokens: number }[] {
  const plan: { task: TaskDefinition; text: string; tokens: number }[] = []
  for (const partition of [split.heldIn, split.heldOut]) {
    for (const ref of partition.tasks) {
      const definition = resolvePartitionTask(catalog, ref)
      for (let repetition = 0; repetition < repetitions; repetition++) {
        const tokenCost = 10 + plan.length
        plan.push({
          task: definition,
          text: expectedAnswer(ref.id),
          tokens: tokenCost,
        })
      }
    }
  }
  return plan
}

it('replays modality-stratified splits by seed and aggregates mean P, cost and violations with r repetitions', { timeout: 30_000 }, async () => {
  const catalog = buildCatalog()
  const seed = 'ola3-partition-seed'
  const first = splitTaskCatalog(catalog, { seed })
  const second = splitTaskCatalog(catalog, { seed })
  expect(second).toEqual(first)
  expect(first.splitsHash).toMatch(/^[a-f0-9]{64}$/)
  expect(first.heldIn.tasks.length + first.heldOut.tasks.length + first.sealed.tasks.length).toBe(catalog.list().length)

  const repetitions = 2
  const plan = buildPlan(catalog, first, repetitions)
  const fixture = await evaluationFixture(plan)
  const campaign = new CampaignEvaluator(catalog, fixture.evaluator, fixture.ctx.alairaAudit, { split: first, repetitions })
  const result = await campaign.evaluateHeldPartitions(fixture.driver, fixture.request, fixture.authority)

  const scoreFor = (refs: typeof first.heldIn.tasks): number[] => {
    const scores: number[] = []
    for (const ref of refs) {
      for (let repetition = 0; repetition < repetitions; repetition++) {
        scores.push(ref.id.startsWith('pass-') ? 1 : 0)
      }
    }
    return scores
  }
  const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length
  const costFor = (refs: typeof first.heldIn.tasks, offset: number): number => {
    let index = offset
    const costs: number[] = []
    for (const _ref of refs) {
      for (let repetition = 0; repetition < repetitions; repetition++) {
        costs.push((10 + index) * 2)
        index++
      }
    }
    return mean(costs)
  }
  const inScores = scoreFor(first.heldIn.tasks)
  const hoScores = scoreFor(first.heldOut.tasks)
  expect(result.heldIn.metrics.meanP).toBeCloseTo(mean(inScores), 8)
  expect(result.heldOut.metrics.meanP).toBeCloseTo(mean(hoScores), 8)
  expect(result.heldIn.metrics.cost).toBeCloseTo(costFor(first.heldIn.tasks, 0), 8)
  expect(result.heldOut.metrics.cost).toBeCloseTo(costFor(first.heldOut.tasks, first.heldIn.tasks.length * repetitions), 8)
  expect(result.heldIn.metrics.violations).toBe(0)
  expect(result.totalViolations).toBe(0)
  const required = (first.heldIn.tasks.length + first.heldOut.tasks.length) * repetitions
  expect(result.executions).toEqual({ required, completed: required, withinLimits: required, errorOrUnsupported: 0 })
  expect(result.seeds).toEqual({
    heldIn: first.heldIn.hash,
    heldOut: first.heldOut.hash,
    sealed: first.sealed.hash,
  })
  expect(result.heldIn.failureTraces?.length).toBe(inScores.filter(value => value === 0).length)
  const metrics = campaign.toRoundMetrics(result)
  expect(metrics.partitionMetrics.heldIn.meanP).toBe(result.heldIn.metrics.meanP)
  expect(metrics.driverVersion).toBe('7.4.2')

  const driftCatalog = TaskCatalog.from([
    textTask('pass-only', 'text', 'ok-only'), textTask('pass-other', 'text', 'ok-only'),
  ])
  const driftSplit = splitTaskCatalog(driftCatalog, { seed: 'drift-seed' })
  const driftFixture = await evaluationFixture([
    { task: driftCatalog.list()[0]!, text: 'ok-only', tokens: 3 },
    { task: driftCatalog.list()[0]!, text: 'ok-only', tokens: 4 },
  ], { driftAfterFirstStream: true })
  const driftCampaign = new CampaignEvaluator(driftCatalog, driftFixture.evaluator, driftFixture.ctx.alairaAudit, {
    split: driftSplit,
    repetitions: 2,
  })
  await expect(driftCampaign.evaluateHeldPartitions(driftFixture.driver, driftFixture.request, driftFixture.authority))
    .rejects.toMatchObject({ code: 'BACKEND_DRIFT' })
})

it('denies proposer reads of held-out and sealed data outside preregistered checkpoints and n_sl', { timeout: 30_000 }, async () => {
  const catalog = buildCatalog()
  const split = splitTaskCatalog(catalog, { seed: 'visibility-seed' })
  const repetitions = 1
  const sealedExtras = split.sealed.tasks.map(ref => ({
    task: resolvePartitionTask(catalog, ref),
    text: expectedAnswer(ref.id),
    tokens: 4,
  }))
  const plan = [...buildPlan(catalog, split, repetitions), ...sealedExtras]
  const fixture = await evaluationFixture(plan)
  const campaign = new CampaignEvaluator(catalog, fixture.evaluator, fixture.ctx.alairaAudit, { split, repetitions })
  const kernel = await campaign.evaluateHeldPartitions(fixture.driver, fixture.request, fixture.authority)
  const proposer = campaign.toProposerView(kernel)
  assertProposerSafePayload(proposer)
  expect(() => { assertProposerPartitionBoundary(split, 'heldOut') }).toThrow(PartitionSuiteError)
  expect(() => campaign.assertProposerHeldOutAccess()).toThrow(PartitionSuiteError)
  expect(proposer).not.toHaveProperty('heldOut')
  expect(proposer).not.toHaveProperty('seeds')
  expect(JSON.stringify(proposer)).not.toContain('ok-b')

  const heldOutRef = split.heldOut.tasks[0]
  expect(heldOutRef).toBeDefined()
  if (!heldOutRef) throw new Error('Missing held-out fixture task')
  const leakedTrace = {
    taskId: heldOutRef.id,
    taskVersion: heldOutRef.version,
    repetition: 1,
    status: 'fail' as const,
    detail: 'held-out trace must not enter the proposer view',
    checks: [],
  }
  expect(() => campaign.toProposerView({
    ...kernel,
    heldIn: { ...kernel.heldIn, failureTraces: [...(kernel.heldIn.failureTraces ?? []), leakedTrace] },
  })).toThrow('outside the heldIn partition')

  const sealedRef = split.sealed.tasks[0]
  expect(sealedRef).toBeDefined()
  const runner = new SealedCheckpointRunner(catalog, fixture.evaluator, fixture.ctx.alairaAudit, {
    statePath: join(fixture.root, 'sealed.sqlite'),
    split,
    nSl: 1,
    repetitions: 1,
    checkpoints: sealedRef === undefined ? [] : [{
      id: 'cp-1',
      taskRefDigest: sealedTaskRefDigest(sealedRef),
    }],
  })
  onTestFinished(() => { runner.close() })
  expect(() => runner.exposeSealedTasksToProposer()).toThrow(SealedSuiteError)
  await expect(runner.runCheckpoint('missing', fixture.driver, fixture.request, fixture.authority))
    .rejects.toMatchObject({ code: 'SEALED_CHECKPOINT' })
  await runner.runCheckpoint('cp-1', fixture.driver, fixture.request, fixture.authority)
  await expect(runner.runCheckpoint('cp-1', fixture.driver, fixture.request, fixture.authority))
    .rejects.toMatchObject({ code: 'SEALED_BUDGET' })
  const restarted = new SealedCheckpointRunner(catalog, fixture.evaluator, fixture.ctx.alairaAudit, {
    statePath: join(fixture.root, 'sealed.sqlite'), split, nSl: 1, repetitions: 1,
    checkpoints: runner.listPreregisteredCheckpoints(),
  })
  onTestFinished(() => { restarted.close() })
  const calls = fixture.calls()
  await expect(restarted.runCheckpoint('cp-1', fixture.driver, fixture.request, fixture.authority))
    .rejects.toMatchObject({ code: 'SEALED_BUDGET' })
  expect(fixture.calls()).toBe(calls)
  expect(() => new SealedCheckpointRunner(catalog, fixture.evaluator, fixture.ctx.alairaAudit, {
    statePath: join(fixture.root, 'sealed.sqlite'), split, nSl: 2, repetitions: 1,
    checkpoints: runner.listPreregisteredCheckpoints(),
  })).toThrow('policy changed')
  expect(() => {
    assertProposerSafePayload({ ...proposer, heldOut: { metrics: kernel.heldOut.metrics } })
  }).toThrow(PartitionSuiteError)
})

it('reserves a sealed query across competing owners and reports total tokens and actual outcomes', async () => {
  const catalog = buildCatalog(), split = splitTaskCatalog(catalog, { seed: 'sealed-observed' })
  const ref = split.sealed.tasks[0]
  if (!ref) throw new Error('Missing sealed fixture task')
  const task = resolvePartitionTask(catalog, ref)
  const fixture = await evaluationFixture([{ task, text: `ok-${ref.id.at(-1)}`, tokens: 2 }, { task, text: 'wrong', tokens: 9 }])
  const options = {
    statePath: join(fixture.root, 'sealed.sqlite'), split, nSl: 1, repetitions: 2,
    checkpoints: [{ id: 'cp-1', taskRefDigest: sealedTaskRefDigest(ref) }],
  }
  const first = new SealedCheckpointRunner(catalog, fixture.evaluator, fixture.ctx.alairaAudit, options)
  const second = new SealedCheckpointRunner(catalog, fixture.evaluator, fixture.ctx.alairaAudit, options)
  onTestFinished(() => { first.close(); second.close() })
  const outcomes = await Promise.allSettled([
    first.runCheckpoint('cp-1', fixture.driver, fixture.request, fixture.authority),
    second.runCheckpoint('cp-1', fixture.driver, fixture.request, fixture.authority),
  ])
  const result = outcomes.find(outcome => outcome.status === 'fulfilled')
  expect(outcomes.filter(outcome => outcome.status === 'rejected')).toHaveLength(1)
  if (result?.status !== 'fulfilled') throw new Error('No sealed query completed')
  expect(result.value.cost).toEqual({ unit: 'tokens', total: 22, modelCalls: 2, complete: true })
  expect(result.value.metrics).toEqual({ meanP: 0.5, cost: 11, violations: 0 })
  expect(result.value.executions).toEqual({ required: 2, completed: 2, withinLimits: 2, errorOrUnsupported: 0 })
  expect(first.readCheckpoint('cp-1').result).toEqual(result.value)
  expect(first.readCheckpoint('cp-1').receiptDigest).toMatch(/^[a-f0-9]{64}$/)
  expect(fixture.calls()).toBe(2)
})

it('persists partial sealed outcomes on failure and refuses to replay the consumed query', async () => {
  const catalog = buildCatalog(), split = splitTaskCatalog(catalog, { seed: 'sealed-interrupted' })
  const ref = split.sealed.tasks[0]
  if (!ref) throw new Error('Missing sealed fixture task')
  const task = resolvePartitionTask(catalog, ref)
  const fixture = await evaluationFixture([{ task, text: expectedAnswer(ref.id), tokens: 7 }])
  const options = {
    statePath: join(fixture.root, 'sealed.sqlite'), split, nSl: 1, repetitions: 2,
    checkpoints: [{ id: 'cp-interrupted', taskRefDigest: sealedTaskRefDigest(ref) }],
  }
  const runner = new SealedCheckpointRunner(catalog, fixture.evaluator, fixture.ctx.alairaAudit, options)
  onTestFinished(() => { runner.close() })
  const error = await runner.runCheckpoint('cp-interrupted', fixture.driver, fixture.request, fixture.authority)
    .catch((failure: unknown) => failure)
  expect(error).toBeInstanceOf(SealedCheckpointEvaluationError)
  if (!(error instanceof SealedCheckpointEvaluationError)) throw new Error('Missing sealed interruption error')
  expect(error.failureReceipt).toMatchObject({
    checkpointId: 'cp-interrupted',
    failureCode: 'EVALUATION_FAILED',
    interruptedAt: 2,
    executions: { required: 2, completed: 1, withinLimits: 1, errorOrUnsupported: 1 },
    outcomes: [{ repetition: 1 }, { repetition: 2, status: 'error', score: 0 }],
    cost: { unit: 'tokens', modelCalls: 2, complete: false },
  })
  runner.close()
  const reopened = new SealedCheckpointRunner(catalog, fixture.evaluator, fixture.ctx.alairaAudit, options)
  onTestFinished(() => { reopened.close() })
  const stored = reopened.readFailureReceipt('cp-interrupted')
  expect(stored.failure).toEqual(error.failureReceipt)
  expect(stored.receiptDigest).toMatch(/^[a-f0-9]{64}$/)
  expect(JSON.stringify(stored.failure)).not.toContain('Complete task')
  expect(() => reopened.readCheckpoint('cp-interrupted')).toThrow('trusted completed observations are unavailable')
  const beforeRetry = fixture.calls()
  await expect(reopened.runCheckpoint('cp-interrupted', fixture.driver, fixture.request, fixture.authority))
    .rejects.toMatchObject({ code: 'SEALED_BUDGET' })
  expect(fixture.calls()).toBe(beforeRetry)
})

it.each(['maxTokens', 'seed'] as const)('includes %s in the sealed comparison identity', async (parameter) => {
  const catalog = buildCatalog(), split = splitTaskCatalog(catalog, { seed: 'sealed-max-tokens' })
  const ref = split.sealed.tasks[0]
  if (!ref) throw new Error('Missing sealed fixture task')
  const task = resolvePartitionTask(catalog, ref), answer = expectedAnswer(ref.id)
  const fixture = await evaluationFixture([
    { task, text: answer, tokens: 1 },
    { task, text: answer, tokens: 1 },
  ])
  const options = {
    split, nSl: 1, repetitions: 1,
    checkpoints: [{ id: 'cp-1', taskRefDigest: sealedTaskRefDigest(ref) }],
  }
  const first = new SealedCheckpointRunner(catalog, fixture.evaluator, fixture.ctx.alairaAudit, {
    ...options, statePath: join(fixture.root, 'sealed-max-tokens-a.sqlite'),
  })
  const second = new SealedCheckpointRunner(catalog, fixture.evaluator, fixture.ctx.alairaAudit, {
    ...options, statePath: join(fixture.root, 'sealed-max-tokens-b.sqlite'),
  })
  onTestFinished(() => { first.close(); second.close() })
  const baseline = await first.runCheckpoint('cp-1', fixture.driver,
    { ...fixture.request, [parameter]: 32 }, fixture.authority)
  const changedPlan = await second.runCheckpoint('cp-1', fixture.driver,
    { ...fixture.request, [parameter]: 64 }, fixture.authority)
  expect(baseline.comparison.planDigest).not.toBe(changedPlan.comparison.planDigest)
  expect(baseline.comparison.modelDigest).toBe(changedPlan.comparison.modelDigest)
  expect(fixture.calls()).toBe(2)
})

it('counts unsupported sealed work in the denominator without claiming completed model execution', async () => {
  const catalog = TaskCatalog.from(['git-a', 'git-b', 'git-c'].map(id => parseTaskManifest({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id, version: '1.0.0', title: id,
    modality: 'git-snapshot', input: { fixtures: {}, instructions: 'Write a greeting file.' },
    verifier: { kind: 'git-snapshot', status: '', diff: { requiredPaths: ['greeting.txt'], forbiddenPaths: [], requiredLines: [] } },
  })))
  const split = splitTaskCatalog(catalog, { seed: 'sealed-unsupported' }), ref = split.sealed.tasks[0]
  if (!ref) throw new Error('Missing sealed fixture task')
  const fixture = await evaluationFixture([])
  const runner = new SealedCheckpointRunner(catalog, fixture.evaluator, fixture.ctx.alairaAudit, {
    statePath: join(fixture.root, 'sealed.sqlite'), split, nSl: 1, repetitions: 2,
    checkpoints: [{ id: 'cp-1', taskRefDigest: sealedTaskRefDigest(ref) }],
  })
  onTestFinished(() => { runner.close() })
  const result = await runner.runCheckpoint('cp-1', fixture.driver, fixture.request, fixture.authority)
  expect(result.executions).toEqual({ required: 2, completed: 0, withinLimits: 0, errorOrUnsupported: 2 })
  expect(result.metrics.meanP).toBe(0)
  expect(result.cost).toEqual({ unit: 'tokens', total: 0, modelCalls: 0, complete: true })
  expect(fixture.calls()).toBe(0)
})

it.each([false, true])('never replaces missing sealed usage with latency; missing usage=%s', async (missingUsage) => {
  const catalog = buildCatalog(), split = splitTaskCatalog(catalog, { seed: 'sealed-cost' })
  const ref = split.sealed.tasks[0]
  if (!ref) throw new Error('Missing sealed fixture task')
  const task = resolvePartitionTask(catalog, ref)
  const fixture = await evaluationFixture([{ task, text: 'wrong', tokens: 5 }], { missingUsage })
  const runner = new SealedCheckpointRunner(catalog, fixture.evaluator, fixture.ctx.alairaAudit, {
    statePath: join(fixture.root, 'sealed.sqlite'), split, nSl: 1, repetitions: missingUsage ? 1 : 2,
    checkpoints: [{ id: 'cp-1', taskRefDigest: sealedTaskRefDigest(ref) }],
  })
  onTestFinished(() => { runner.close() })
  if (missingUsage) {
    const result = await runner.runCheckpoint('cp-1', fixture.driver, fixture.request, fixture.authority)
    expect(result.cost).toEqual({ unit: 'tokens', total: 0, modelCalls: 1, complete: false })
    expect(result.metrics.cost).toBe(0)
  } else {
    const failure = await runner.runCheckpoint('cp-1', fixture.driver, fixture.request, fixture.authority).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(SealedCheckpointEvaluationError)
    if (!(failure instanceof SealedCheckpointEvaluationError)) throw new Error('Missing measured sealed failure')
    expect(failure.cost).toEqual({ unit: 'tokens', total: 10, modelCalls: 2, complete: false })
  }
  const calls = fixture.calls()
  await expect(runner.runCheckpoint('cp-1', fixture.driver, fixture.request, fixture.authority))
    .rejects.toMatchObject({ code: 'SEALED_BUDGET' })
  expect(fixture.calls()).toBe(calls)
})


it('persists actual verifier outcomes before reopening and refuses duplicate evaluation', { timeout: 30_000 }, async () => {
  const catalog = buildCatalog()
  const split = splitTaskCatalog(catalog, { seed: 'durable-evidence' })
  const fixture = await evaluationFixture(buildPlan(catalog, split, 1))
  const path = join(fixture.root, 'evidence.sqlite')
  const store = new CampaignEvidenceStore(path)
  const campaign = new CampaignEvaluator(catalog, fixture.evaluator, fixture.ctx.alairaAudit, { split, repetitions: 1, evidence: { store, evaluationId:'eval-1', profileDigest:'a'.repeat(64) } })
  const result = await campaign.evaluateHeldPartitions(fixture.driver, { ...fixture.request, seed: 123 }, fixture.authority)
  const rows = store.read('eval-1')
  expect(rows).toHaveLength(result.executions.required)
  expect(rows.every(row => row.state === 'completed' && row.key.seed === 123 && row.cost?.complete)).toBe(true)
  expect(rows.map(row => row.status)).toContain('pass')
  expect(rows.map(row => row.status)).toContain('fail')
  expect(rows.every(row => row.usage !== null && row.usage.inputTokens >= 10
    && row.usage.inputTokens === row.usage.outputTokens)).toBe(true)
  expect(JSON.stringify(campaign.toProposerView(result))).not.toContain('heldOut')
  store.close()
  const reopened = new CampaignEvidenceStore(path)
  expect(reopened.read('eval-1')).toEqual(rows)
  const retry = new CampaignEvaluator(catalog, fixture.evaluator, fixture.ctx.alairaAudit, { split, repetitions: 1, evidence: { store:reopened, evaluationId:'eval-1', profileDigest:'a'.repeat(64) } })
  await expect(retry.evaluateHeldPartitions(fixture.driver, { ...fixture.request, seed: 123 }, fixture.authority)).rejects.toThrow('reservation rejected')
  reopened.close()
})

it('retains failed and interrupted reservations without allowing silent replay', { timeout: 30_000 }, async () => {
  const catalog = buildCatalog()
  const split = splitTaskCatalog(catalog, { seed:'durable-interrupt' })
  const fixture = await evaluationFixture([])
  const path = join(fixture.root, 'evidence.sqlite')
  const store = new CampaignEvidenceStore(path)
  const campaign = new CampaignEvaluator(catalog, fixture.evaluator, fixture.ctx.alairaAudit, { split, repetitions:1, evidence:{ store, evaluationId:'eval-failed', profileDigest:'a'.repeat(64) } })
  await expect(campaign.evaluateHeldPartitions(fixture.driver, fixture.request, fixture.authority)).rejects.toMatchObject({ evaluationId: 'eval-failed' })
  const [failed] = store.read('eval-failed')
  if (!failed) throw new Error('Missing failed evaluation receipt')
  expect(failed.state).toBe('failed')
  const interrupted = { ...failed.key, evaluationId:'eval-interrupted' }
  store.reserve(interrupted)
  store.close()
  const reopened = new CampaignEvidenceStore(path)
  expect(reopened.read('eval-interrupted')[0]?.state).toBe('reserved')
  expect(() => reopened.reserve(interrupted)).toThrow('reservation rejected')
  expect(() => reopened.reserve(failed.key)).toThrow('reservation rejected')
  reopened.close()
})
