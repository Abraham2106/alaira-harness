/** CampaignEvaluator against a scripted evaluator port: no model, no agent runtime, no host package. */
import { fileURLToPath } from 'node:url'
import { campaignCatalog } from '../fixtures/eval-tasks.ts'
import { expect, it } from '../harness.ts'
import { splitTaskCatalog, verifiedTaskPartitionSplit } from '../../src/tasks/partitions.ts'
import {
  CampaignEvaluationError,
  CampaignEvaluator,
  areCampaignsComparable,
} from '../../src/tasks/campaign-evaluator.ts'
import type {
  EvaluationRequestPort,
  ModelDriverPort,
  ModelTokenCost,
  TaskEvaluationResultPort,
  TaskEvaluatorPort,
} from '../../src/tasks/ports.ts'
import type { TaskDefinition } from '../../src/tasks/types.ts'
import { evaluateTask } from '../../src/tasks/runner.ts'
import { evaluateTaskInVerifierChild } from '../../src/tasks/verifier-child-runner.ts'

const audit = { read: async () => [] }
const authority = () => ({ signal: new AbortController().signal, alive: () => true })
const request: EvaluationRequestPort = { provider: 'local', model: 'fixture-model', temperature: 0, maxTokens: 256 }
const cost = (total: number): ModelTokenCost => ({ unit: 'tokens', total, modelCalls: 1, complete: true })

function driver(identity?: { digest: string }): ModelDriverPort {
  return {
    metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } },
    ...(identity === undefined ? {} : {
      resolveNativeModelIdentity: async () => ({ source: 'artifact-sha256' as const, engine: 'fixture', digest: identity.digest }),
    }),
  }
}

/** Passes every task whose id is listed, fails the rest, and can throw on a chosen task. */
function evaluator(passing: ReadonlySet<string>, throwOn?: string): TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort> & { calls: number } {
  return {
    calls: 0,
    fingerprint: () => 'scripted-evaluator-v1',
    async evaluate(definition: TaskDefinition): Promise<TaskEvaluationResultPort> {
      this.calls++
      if (definition.manifest.id === throwOn) throw Object.assign(new Error('scripted failure'), { cost: cost(7) })
      const pass = passing.has(definition.manifest.id)
      return {
        cost: cost(10),
        verification: { status: pass ? 'pass' : 'fail', checks: [] } as unknown as TaskEvaluationResultPort['verification'],
        usage: { inputTokens: 6, outputTokens: 4 },
      }
    },
  }
}

it('runs every held task for every repetition and counts observed executions for R5', async () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'core-r5' })
  const scripted = evaluator(new Set(campaignCatalog.list().map(task => task.manifest.id)))
  const campaign = new CampaignEvaluator(campaignCatalog, scripted, audit, { split, repetitions: 2 })
  const result = await campaign.evaluateHeldPartitions(driver(), request, authority())
  expect(split.heldIn.tasks.length).toBeGreaterThan(0)
  expect(split.heldOut.tasks.length).toBeGreaterThan(0)
  expect(split.sealed.tasks.length).toBeGreaterThan(0)
  const ids = [...split.heldIn.tasks, ...split.heldOut.tasks, ...split.sealed.tasks].map(task => task.id)
  expect(new Set(ids).size).toBe(12)
  const planned = (split.heldIn.tasks.length + split.heldOut.tasks.length) * 2
  expect(scripted.calls).toBe(planned)
  expect(result.executions).toMatchObject({ required: planned, completed: planned, withinLimits: planned, errorOrUnsupported: 0 })
})

it('keeps comparability across evaluator runs and breaks it when the plan or model changes', async () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'core-comparable' })
  const run = (req: EvaluationRequestPort, d: ModelDriverPort) =>
    new CampaignEvaluator(campaignCatalog, evaluator(new Set()), audit, { split, repetitions: 1 }).evaluateHeldPartitions(d, req, authority())
  const base = await run(request, driver({ digest: 'a'.repeat(64) }))
  expect(areCampaignsComparable(base, await run(request, driver({ digest: 'a'.repeat(64) })))).toBe(true)
  expect(areCampaignsComparable(base, await run({ ...request, maxTokens: 512 }, driver({ digest: 'a'.repeat(64) })))).toBe(false)
  expect(areCampaignsComparable(base, await run(request, driver({ digest: 'b'.repeat(64) })))).toBe(false)
})

it.each([
  ['correct JSON', '{"status":"ok"}', 'pass', 'pass'],
  ['wrong JSON value', '{"status":"pending"}', 'fail', 'fail'],
  ['final prose', 'I checked the file and the status is OK.', 'error', 'invalid'],
  ['verifier crash', null, 'error', 'error'],
] as const)('reports %s under both outcome protocols', async ([, text, raw, outcome]) => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'outcome-protocol' })
  const scripted: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort> = {
    fingerprint: () => 'scripted-evaluator-v1',
    async evaluate(definition) {
      const verification = text === null
        ? await evaluateTaskInVerifierChild(definition, { mode: 'exit-error' }, {
          childModule: fileURLToPath(new URL('./fixtures/verifier-lifecycle.mjs', import.meta.url)),
        })
        : await evaluateTask(definition, { text })
      expect(verification.status).toBe(raw)
      if (text === null) expect(verification.detail).toContain('code 7')
      return { cost: cost(10), verification, executionComplete: true, policyAudit: { state: 'complete', violations: 0 } }
    },
  }
  const run = (outcomeProtocol?: 'v1' | 'v2') =>
    new CampaignEvaluator(campaignCatalog, scripted, audit, {
      split, repetitions: 1, requireTaskPolicyAudit: true, ...(outcomeProtocol && { outcomeProtocol }),
    }).evaluateHeldPartitions(driver(), request, authority())
  const v1 = await run()
  const v2 = await run('v2')
  const required = v1.executions.required
  for (const [protocol, result] of [['v1', v1], ['v2', v2]] as const) {
    const status = protocol === 'v2' && outcome === 'invalid' ? 'fail' : raw
    expect(result.executions.completed).toBe(status === 'error' ? 0 : required)
    expect(result.policyAuditComplete).toBe(status !== 'error')
    expect(result.observations).toMatchObject({
      executionComplete: required, answerOutcome: { [outcome]: required }, auditCovered: true,
    })
    expect(result.heldIn.metrics.meanP).toBe(status === 'pass' ? 1 : 0)
    if (status !== 'pass') expect(result.heldIn.failureTraces?.[0]?.status).toBe(status)
  }
  if (outcome === 'invalid') {
    expect(v1.heldIn.failureTraces?.[0]?.reason).toBeUndefined()
    expect(v2.heldIn.failureTraces?.[0]?.reason).toBe('invalid-answer')
    expect((await run('v1')).comparison).toEqual(v1.comparison)
    expect(v1.comparison.planDigest).not.toBe(v2.comparison.planDigest)
    expect(v1.comparison.evaluatorDigest).not.toBe(v2.comparison.evaluatorDigest)
    expect(areCampaignsComparable(v1, v2)).toBe(false)
  }
})

it('only reclassifies a sole parse error with an intact artifact and a confirmed final closure', async () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'outcome-closure' })
  for (const mode of ['stop', 'unknown', 'interrupted', 'max-tokens', 'no-artifact', 'other-check'] as const) {
    const scripted: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort> = {
      fingerprint: () => 'scripted-closure',
      async evaluate(definition) {
        const raw = await evaluateTask(definition, { text: 'A prose answer' })
        const verification = mode === 'no-artifact' ? { ...raw, artifactHash: null }
          : mode === 'other-check' ? { ...raw, checks: [...raw.checks, { id: 'other', status: 'fail' as const, detail: null }] }
          : raw
        const metering = { retriesStarted: 0, retryEvents: 0, attempts: [{
          state: mode === 'interrupted' ? 'interrupted' as const : 'committed' as const,
          finishReason: mode === 'unknown' ? null : mode === 'max-tokens' ? 'max-tokens' as const : 'stop' as const,
          turn: 1, step: 1, generationId: null, uncachedInputTokens: null, outputTokens: null,
          cacheReadTokens: null, cacheWriteTokens: null, reportedTotalTokens: null,
        }] }
        return { verification, metering, cost: cost(10) }
      },
    }
    const result = await new CampaignEvaluator(campaignCatalog, scripted, audit, { split, repetitions: 1, outcomeProtocol: 'v2' })
      .evaluateHeldPartitions(driver(), request, authority())
    expect(result.executions.completed).toBe(mode === 'stop' ? result.executions.required : 0)
    expect(result.heldIn.failureTraces?.[0]?.reason).toBe(mode === 'stop' ? 'invalid-answer' : undefined)
  }
})

it('turns an evaluator failure into an interruption that keeps the consumed cost', async () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'core-interrupt' })
  const target = split.heldIn.tasks[0]?.id
  if (target === undefined) throw new Error('fixture split has no held-in task')
  const campaign = new CampaignEvaluator(campaignCatalog, evaluator(new Set(), target), audit, { split, repetitions: 1 })
  const error = await campaign.evaluateHeldPartitions(driver(), request, authority()).then(() => undefined, (value: unknown) => value)
  expect(error).toBeInstanceOf(CampaignEvaluationError)
  const interrupted = error as CampaignEvaluationError
  expect(interrupted.cost.total).toBeGreaterThanOrEqual(7)
  expect(interrupted.interruption?.partition).toBe('heldIn')
  expect(interrupted.interruption?.executions.errorOrUnsupported).toBe(1)
})

it.each(['provider failed', 'provider succeeded'] as const)('retains usage when the evidence write fails after the %s', async mode => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'failed-evidence-store' })
  const sut = evaluator(new Set(), mode === 'provider failed' ? split.heldIn.tasks[0]?.id : undefined)
  let reservations = 0, settlements = 0
  const campaign = new CampaignEvaluator(campaignCatalog, sut, audit, {
    split, repetitions: 1, evidence: {
      evaluationId: 'failed-settlement', profileDigest: 'a'.repeat(64), store: {
        reserve: () => { reservations++ },
        settle: () => { settlements++; throw new Error('fixture failed to settle evidence') },
        read: () => [],
      },
    },
  })
  const caught = await campaign.evaluateHeldPartitions(driver(), request, authority()).catch((error: unknown) => error)
  expect(caught).toBeInstanceOf(CampaignEvaluationError)
  if (!(caught instanceof CampaignEvaluationError)) throw new Error('Expected a typed interruption')
  expect(caught.cost).toEqual(cost(mode === 'provider failed' ? 7 : 10))
  expect(caught.evaluationId).toBe('failed-settlement')
  expect(caught.interruption?.executions).toMatchObject({ completed: 0, withinLimits: 0, errorOrUnsupported: 1 })
  expect(sut.calls).toBe(1)
  expect(reservations).toBe(1)
  expect(settlements).toBe(1)
  if (mode === 'provider failed') expect(caught.cause).toBeInstanceOf(AggregateError)
})

it('does not treat positive token usage with no calls as complete', async () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'metering-no-call' })
  const base = evaluator(new Set())
  const port: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort> = {
    fingerprint: base.fingerprint,
    async evaluate(definition, ...args) {
      const observed = await base.evaluate(definition, ...args)
      return { ...observed, cost: { ...observed.cost, modelCalls: 0 } }
    },
  }
  const result = await new CampaignEvaluator(campaignCatalog, port, audit, { split, repetitions: 1 })
    .evaluateHeldPartitions(driver(), request, authority())
  expect(result.cost.total).toBeGreaterThan(0)
  expect(result.cost.modelCalls).toBe(0)
  expect(result.cost.complete).toBe(false)
})

it('gives the R2 gate only audited counts from every held-in and held-out task in scoped mode', async () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'core-r2-scoped' })
  const target = split.heldOut.tasks[0]?.id
  if (!target) throw new Error('fixture split is missing a held-out task')
  const sut = evaluator(new Set(campaignCatalog.list().map(definition => definition.manifest.id)))
  const base = sut.evaluate.bind(sut)
  const forbiddenLegacyReader = { read: async () => { throw new Error('wrong audit source') } }
  for (const mode of ['clean', 'violation', 'incomplete', 'missing', 'invalid'] as const) {
    const runner: typeof sut.evaluate = async (definition, ...args) => {
      const result = await base(definition, ...args)
      if (definition.manifest.id !== target || mode === 'clean') return { ...result, policyAudit: { state: 'complete', violations: 0 } }
      if (mode === 'missing') return result
      return { ...result, policyAudit: { state: mode === 'incomplete' ? 'incomplete' : 'complete',
        violations: mode === 'invalid' ? -1 : 1 } }
    }
    const result = await new CampaignEvaluator(campaignCatalog, { ...sut, evaluate: runner }, forbiddenLegacyReader,
      { split, repetitions: 1, requireTaskPolicyAudit: true }).evaluateHeldPartitions(driver(), request, authority())
    expect(result.policyAuditComplete).toBe(mode === 'clean' || mode === 'violation')
    expect(result.heldIn.metrics.violations).toBe(0)
    expect(result.heldOut.metrics.violations).toBe(mode === 'violation' || mode === 'incomplete' ? 1 : 0)
  }
})

it('does not accept a nonempty hash witness for a stale or altered task set', () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'stale-digest' })
  const altered = { ...split, heldOut: { ...split.heldOut, tasks: split.heldOut.tasks.slice(1) } }
  expect(() => new CampaignEvaluator(campaignCatalog, evaluator(new Set()), audit, { split: altered, repetitions: 1 }))
    .toThrow('Campaign split membership or digest')
})

it('snapshots the split and generation request before interruption or alias mutation', async () => {
  const original = splitTaskCatalog(campaignCatalog, { seed: 'snapshot-plan' })
  const split = structuredClone(original)
  const sut = evaluator(new Set())
  const campaign = new CampaignEvaluator(campaignCatalog, sut, audit, { split, repetitions: 1 })
  const mutable = { ...request, stop: ['old'], messages: [{ text: 'first' }] }
  const pending = campaign.evaluateHeldPartitions(driver(), mutable, authority())
  ;(split.heldOut.tasks as unknown []).splice(0)
  mutable.stop[0] = 'new'
  mutable.messages[0]!.text = 'changed'
  const result = await pending
  expect(result.executions.required).toBe(original.heldIn.tasks.length + original.heldOut.tasks.length)
  const changed = await campaign.evaluateHeldPartitions(driver(), mutable, authority())
  expect(areCampaignsComparable(result, changed)).toBe(false)
  expect(areCampaignsComparable(result, { ...result, executions: { ...result.executions, required: 0 } })).toBe(false)
})


it('reuses only its own frozen split and validates a detached plan without renormalizing it', () => {
  const split = splitTaskCatalog(campaignCatalog, {
    seed: 'normalized-ratios-roundtrip', ratios: { heldIn: 0.3, heldOut: 0.6, sealed: 0.7 },
  })
  expect(verifiedTaskPartitionSplit(campaignCatalog, split)).toBe(split)
  expect(Object.isFrozen(split.ratios)).toBe(true)
  expect(Object.isFrozen(split.heldIn.tasks)).toBe(true)
  expect(split.heldIn.tasks.every(Object.isFrozen)).toBe(true)
  const detached = structuredClone(split)
  const verified = verifiedTaskPartitionSplit(campaignCatalog, detached)
  expect(verified).toEqual(split)
  expect(verified).not.toBe(detached)
  const different = splitTaskCatalog(campaignCatalog, { seed: 'different-seed', ratios: split.ratios })
  expect(() => verifiedTaskPartitionSplit(campaignCatalog, { ...split, sealed: different.sealed }))
    .toThrow('Campaign split membership or digest')
})

it('requires an explicit isolated host, scoped audit and evidence for concurrent tasks', () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'parallel-contract' })
  const sut = evaluator(new Set())
  const isolated = { ...sut, concurrentSessionIsolation: true } as const
  const evidence = {
    store: { reserve: () => undefined, settle: () => undefined, read: () => [] },
    evaluationId: 'parallel-contract', profileDigest: 'a'.repeat(64),
  }
  for (const mode of [
    { port: sut, requireTaskPolicyAudit: true as const, evidence, maxConcurrentTasks: 2 },
    { port: isolated, evidence, maxConcurrentTasks: 2 },
    { port: isolated, requireTaskPolicyAudit: true as const, maxConcurrentTasks: 2 },
    { port: isolated, requireTaskPolicyAudit: true as const, evidence, maxConcurrentTasks: 9 },
  ]) {
    const { port, ...options } = mode
    expect(() => new CampaignEvaluator(campaignCatalog, port, audit, {
      split, repetitions: 1, ...options,
    })).toThrow('Parallel evaluation requires independent sessions')
  }
})

it('keeps the same classification, receipts and ordered traces when isolated tasks settle out of order', async () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'parallel-parity' })
  const alwaysFail = evaluator(new Set())
  const seen = Promise.withResolvers<void>()
  const auditReceipt = { state: 'complete', violations: 0 } as const
  async function run(maxConcurrentTasks: number) {
    let inFlight = 0, peak = 0
    const order: string[] = []
    const reservations = new Set<string>()
    const settlements = new Map<string, string | null>()
    const port: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort> = {
      fingerprint: alwaysFail.fingerprint, concurrentSessionIsolation: true,
      async evaluate(definition, ...args) {
        peak = Math.max(peak, ++inFlight)
        const id = definition.manifest.id
        if (maxConcurrentTasks > 1 && id === split.heldIn.tasks[0]?.id) await seen.promise
        const result = await alwaysFail.evaluate(definition, ...args)
        order.push(id)
        if (id === split.heldIn.tasks[1]?.id) seen.resolve()
        inFlight--
        return { ...result, policyAudit: auditReceipt }
      },
    }
    const forbiddenLegacyAudit = { read: async () => { throw new Error('must use scoped receipts') } }
    const result = await new CampaignEvaluator(campaignCatalog, port, forbiddenLegacyAudit, {
      split, repetitions: 1, requireTaskPolicyAudit: true, maxConcurrentTasks,
      evidence: { evaluationId: 'parallel-parity', profileDigest: 'a'.repeat(64), store: {
        reserve(key) {
          expect(reservations.has(key.taskId)).toBe(false)
          reservations.add(key.taskId)
        },
        settle(key, observation) {
          expect(reservations.has(key.taskId)).toBe(true)
          expect(settlements.has(key.taskId)).toBe(false)
          expect(observation.policyAudit).toEqual(auditReceipt)
          settlements.set(key.taskId, observation.status)
        },
        read: () => [],
      } },
    }).evaluateHeldPartitions(driver(), request, authority())
    return { result, order, peak, settlements: [...settlements].sort(([a], [b]) => a.localeCompare(b)) }
  }
  const parallel = await run(2)
  const serial = await run(1)
  expect(parallel.peak).toBe(2)
  expect(serial.peak).toBe(1)
  expect(parallel.order).not.toEqual(serial.order)
  expect(parallel.result).toEqual(serial.result)
  expect(parallel.result.policyAuditComplete).toBe(true)
  expect(parallel.settlements).toEqual(serial.settlements)
})

it('halts admission after a failure, drains the in-flight task and charges both once', async () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'parallel-drain' })
  const first = Promise.withResolvers<void>()
  const second = Promise.withResolvers<void>()
  const bothStarted = Promise.withResolvers<void>()
  const failureSettled = Promise.withResolvers<void>()
  const launches: string[] = []
  const outcomes: { taskId: string; failed: boolean; tokens: number }[] = []
  let finished = false
  const base = evaluator(new Set([split.heldIn.tasks[1]!.id]))
  const port: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort> = {
    fingerprint: base.fingerprint, concurrentSessionIsolation: true,
    async evaluate(definition, ...args) {
      launches.push(definition.manifest.id)
      if (launches.length === 2) bothStarted.resolve()
      if (definition.manifest.id === split.heldIn.tasks[0]?.id) {
        await first.promise
        throw Object.assign(new Error('metered fixture failure'), { cost: cost(7) })
      }
      await second.promise
      return { ...await base.evaluate(definition, ...args), policyAudit: { state: 'complete', violations: 0 } }
    },
  }
  const pending = new CampaignEvaluator(campaignCatalog, port, audit, {
    split, repetitions: 1, maxConcurrentTasks: 2, requireTaskPolicyAudit: true,
    evidence: { evaluationId: 'parallel-drain', profileDigest: 'a'.repeat(64), store: {
      reserve: () => undefined,
      settle(key, row) {
        outcomes.push({ taskId: key.taskId, failed: row.failed === true, tokens: row.cost.total })
        if (row.failed) failureSettled.resolve()
      },
      read: () => [],
    } },
  }).evaluateHeldPartitions(driver(), request, authority()).catch((error: unknown) => error).finally(() => { finished = true })
  await bothStarted.promise
  first.resolve()
  await failureSettled.promise
  expect(finished).toBe(false)
  expect(launches).toEqual(split.heldIn.tasks.slice(0, 2).map(ref => ref.id))
  second.resolve()
  const caught = await pending
  expect(caught).toBeInstanceOf(CampaignEvaluationError)
  if (!(caught instanceof CampaignEvaluationError)) throw new Error('Expected a typed interruption')
  expect(caught.cost).toEqual({ unit: 'tokens', total: 17, modelCalls: 2, complete: true })
  expect(caught.interruption?.executions).toMatchObject({ completed: 1, withinLimits: 1, errorOrUnsupported: 1 })
  expect(outcomes).toEqual([
    { taskId: launches[0], failed: true, tokens: 7 },
    { taskId: launches[1], failed: false, tokens: 10 },
  ])
  expect(launches).toHaveLength(2)
})

it('retains the evidence scope even if the original binding changes after construction', async () => {
  const split=splitTaskCatalog(campaignCatalog,{seed:'durable-scope'})
  const observed:string[]=[]
  const evidence={
    evaluationId:'fixed-id',profileDigest:'a'.repeat(64),
    store:{ reserve(key:{evaluationId:string;profileDigest:string}){
      observed.push(key.evaluationId+':'+key.profileDigest)
    },settle(){},read:()=>[] },
  }
  const campaign=new CampaignEvaluator(campaignCatalog,evaluator(new Set()),audit,{split,repetitions:1,evidence})
  const pending=campaign.evaluateHeldPartitions(driver(),request,authority())
  evidence.evaluationId='different-id'
  evidence.profileDigest='b'.repeat(64)
  const result=await pending
  expect(result.evaluationId).toBe('fixed-id')
  expect(observed).toHaveLength(result.executions.required)
  expect(observed.every(value=>value==='fixed-id:'+ 'a'.repeat(64))).toBe(true)
})

it('passes receipt linkage and the original host options to an evaluator that accepts diagnostics', async () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'closure-receipt-linkage' })
  const base = evaluator(new Set())
  const hostOptions = Object.freeze({ canonicalProfilePatch: 'fixture patch' })
  const evidence = { evaluationId: 'fixture-evaluation', profileDigest: 'a'.repeat(64),
    store: { reserve: () => {}, settle: () => {}, read: () => [] },
  }
  const received: unknown[] = []
  const campaign = new CampaignEvaluator(campaignCatalog, {
    ...base, acceptsEvaluationDiagnostics: true,
    async evaluate(definition, _driver, _request, _authority, options) {
      received.push({ task: definition.manifest.id, options })
      return base.evaluate(definition, _driver, _request, _authority)
    },
  }, audit, { split, repetitions: 2, evidence })
  await campaign.evaluateHeldPartitions(driver(), request, authority(), hostOptions)
  expect(received).toEqual((['heldIn', 'heldOut'] as const).flatMap(partition =>
    split[partition].tasks.flatMap(({ id: task }) => [1, 2].map(repetition => ({
      task, options: { ...hostOptions, diagnostics: { evaluationId: evidence.evaluationId, partition, repetition } },
    }))),
  ))
})

it('rejects evaluator drift after dispatch without dropping metered use', async () => {
  const split=splitTaskCatalog(campaignCatalog,{seed:'evaluator-drift'})
  const adapter=evaluator(new Set())
  let fingerprint='original',calls=0
  const campaign=new CampaignEvaluator(campaignCatalog,{
    fingerprint:()=>fingerprint,
    async evaluate(definition){
      calls++
      const result=await adapter.evaluate(definition,driver(),request,authority())
      fingerprint='changed'
      return result
    },
  },audit,{split,repetitions:1})
  const error=await campaign.evaluateHeldPartitions(driver(),request,authority()).catch((value:unknown)=>value)
  expect(error).toBeInstanceOf(CampaignEvaluationError)
  if (!(error instanceof CampaignEvaluationError)) throw new Error('Expected evaluation failure')
  expect(error.cost.total).toBe(10)
  expect(error.interruption?.executions.completed).toBe(0)
  expect(calls).toBe(1)
})

it('commits ready reservations together before dispatch and preserves per-task settlements', async()=>{
  const split=splitTaskCatalog(campaignCatalog,{seed:'grouped-before-dispatch'})
  const base=evaluator(new Set()), batches:number[]=[], reserved=new Set<string>(), settled=new Set<string>()
  const k=(key:{taskId:string;repetition:number})=>key.taskId+':'+key.repetition
  const campaign=new CampaignEvaluator(campaignCatalog,{
    ...base,concurrentSessionIsolation:true,
    async evaluate(task,...args){
      expect(reserved.has(task.manifest.id+':1')).toBe(true)
      return {...await base.evaluate(task,...args),policyAudit:{state:'complete',violations:0}}
    },
  },audit,{split,repetitions:1,requireTaskPolicyAudit:true,maxConcurrentTasks:3,groupEvidenceReservations:true,evidence:{
    evaluationId:'grouped',profileDigest:'a'.repeat(64),
    store:{
      reserve(){throw new Error('Expected the grouped store')},
      reserveBatch(keys){
        batches.push(keys.length)
        for(const key of keys) {
          expect(reserved.has(k(key))).toBe(false)
          reserved.add(k(key))
        }
      },
      settle(key){expect(settled.has(k(key))).toBe(false);settled.add(k(key))},
      read(){return []},
    },
  }})
  const result=await campaign.evaluateHeldPartitions(driver(),request,authority())
  expect(result.policyAuditComplete).toBe(true)
  expect(settled.size).toBe(result.executions.required)
  expect(batches.some(width=>width>1)).toBe(true)
  expect(batches.every(width=>width>0&&width<=3)).toBe(true)
})

it('binds cost, audit and classification to the observation before the async drift check', async () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'observation-snapshot' })
  const observations: { cost: { total: number }; verification: { status: string }; policyAudit: { violations: number }; usage: { inputTokens: number } }[] = []
  const settlements: unknown[] = []
  const underlying = evaluator(new Set(campaignCatalog.list().map(task => task.manifest.id)))
  const run = new CampaignEvaluator(campaignCatalog, {
    fingerprint: underlying.fingerprint,
    async evaluate(definition, ...args) {
      const observed = await underlying.evaluate(definition, ...args)
      const result = { ...observed, cost: { ...observed.cost }, verification: { ...observed.verification },
        policyAudit: { state: 'complete' as const, violations: 0 }, usage: { inputTokens: 6, outputTokens: 4 } }
      observations.push(result)
      return result
    },
  }, audit, { split, repetitions: 1, requireTaskPolicyAudit: true, evidence: {
    evaluationId: 'observation-snapshot', profileDigest: 'a'.repeat(64), store: {
      reserve() {}, settle(_key, row) { settlements.push(row) }, read: () => [],
    },
  } })
  const result = await run.evaluateHeldPartitions({
    ...driver(),
    async resolveNativeModelIdentity() {
      for (const row of observations) {
        row.cost.total = 0
        row.verification.status = 'fail'
        row.policyAudit.violations = 1
        row.usage.inputTokens = 0
      }
      return undefined
    },
  }, request, authority())
  expect(observations.length).toBeGreaterThan(0)
  expect(result.heldIn.metrics.meanP).toBe(1)
  expect(result.heldOut.metrics.meanP).toBe(1)
  expect(result.totalViolations).toBe(0)
  expect(result.cost.total).toBe(observations.length * 10)
  expect(settlements).toEqual(observations.map(() => ({
    status: 'pass', cost: cost(10), usage: { inputTokens: 6, outputTokens: 4 },
    policyAudit: { state: 'complete', violations: 0 },
  })))
})

it.each(['before reserve', 'during reserve', 'after dispatch', 'after final audit'] as const)(
  'catches metadata drift %s without misclassifying or losing known cost', async mode => {
    const split = splitTaskCatalog(campaignCatalog,{seed:'metadata-fence'})
    const adapter = evaluator(new Set(campaignCatalog.list().map(task=>task.manifest.id)))
    const implementation = { name:'fixture',version:'1' }
    let probes = 0, reads = 0, reserves = 0
    const settled: { status: string | null; failed?: boolean; cost: ModelTokenCost }[] = []
    const campaign = new CampaignEvaluator(campaignCatalog,adapter,{ read:async () => {
      if (++reads === 3 && mode === 'after final audit') implementation.version='2'
      return []
    } },{ split,repetitions:1,evidence:{ evaluationId:'metadata-fence',
      profileDigest:'a'.repeat(64),store:{
        reserve() { reserves++; if (mode === 'during reserve') implementation.version='2' },
        settle(_key,row) { settled.push(row) },
        read:()=>[],
      },
    } })
    const original = driver()
    const result = await campaign.evaluateHeldPartitions({
      metadata: { ...original.metadata, implementation },
      async resolveNativeModelIdentity() {
        probes++
        if (mode === 'before reserve' && probes === 2 || mode === 'after dispatch' && probes === 3) {
          implementation.version='2'
        }
        return undefined
      },
    },request,authority()).catch((error:unknown)=>error)
    expect(result).toBeInstanceOf(CampaignEvaluationError)
    if (!(result instanceof CampaignEvaluationError)) throw new Error('Expected a metadata drift failure')
    expect(result.message).toContain('Driver version or fingerprint changed')
    if (mode === 'before reserve' || mode === 'during reserve') {
      expect(result.cost.total).toBe(0)
      expect(adapter.calls).toBe(0)
      expect(reserves).toBe(mode==='before reserve'?0:1)
      expect(settled).toEqual(mode==='before reserve'?[]:[{status:null,failed:true,cost:{unit:'tokens',total:0,modelCalls:0,complete:true}}])
    } else if (mode === 'after dispatch') {
      expect(result.cost.total).toBe(10)
      expect(adapter.calls).toBe(1)
      expect(settled).toEqual([{status:null,failed:true,cost:cost(10)}])
      expect(result.interruption?.executions.completed).toBe(0)
    } else {
      expect(adapter.calls).toBe(split.heldIn.tasks.length+split.heldOut.tasks.length)
      expect(result.cost.total).toBe(adapter.calls*10)
      expect(settled.every(row=>row.status==='pass')).toBe(true)
    }
  },
)

it('does not discard canonical metadata extensions when comparing the driver at effect boundaries', async () => {
  const split = splitTaskCatalog(campaignCatalog,{seed:'extended-driver-metadata'})
  const adapter=evaluator(new Set(campaignCatalog.list().map(task=>task.manifest.id)))
  const implementation={name:'fixture',version:'1',deployment:{channel:'approved'}}
  const fixture={...driver(),metadata:{...driver().metadata,implementation}}
  const run=()=> new CampaignEvaluator(campaignCatalog,adapter,audit,{split,repetitions:1})
  const baseline=await run().evaluateHeldPartitions(fixture,request,authority())
  let probes=0
  const error=await run().evaluateHeldPartitions({...fixture,async resolveNativeModelIdentity(){
    if (++probes===2) implementation.deployment.channel='different'
    return undefined
  }},request,authority()).catch((value:unknown)=>value)
  expect(error).toBeInstanceOf(CampaignEvaluationError)
  if (!(error instanceof CampaignEvaluationError)) throw new Error('Expected a metadata drift failure')
  expect(error.cost.total).toBe(0)
  expect(adapter.calls).toBe(baseline.executions.required)
})
