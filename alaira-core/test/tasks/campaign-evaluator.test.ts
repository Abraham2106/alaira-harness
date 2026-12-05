/** CampaignEvaluator against a scripted evaluator port: no model, no agent runtime, no host package. */
import { campaignCatalog } from '../fixtures/eval-tasks.ts'
import { expect, it } from '../harness.ts'
import { splitTaskCatalog } from '../../src/tasks/partitions.ts'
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
