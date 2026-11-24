/** CampaignEvaluator against a scripted evaluator port: no model, no agent runtime, no host package. */
import { join } from 'node:path'
import { expect, it } from '../harness.ts'
import { loadTaskCatalog } from '../../src/tasks/catalog.ts'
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

const catalog = loadTaskCatalog(join(import.meta.dirname, '../../catalogs/confirmatory-alaira-owned'))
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
  const split = splitTaskCatalog(catalog, { seed: 'core-r5' })
  const scripted = evaluator(new Set(catalog.list().map(task => task.manifest.id)))
  const campaign = new CampaignEvaluator(catalog, scripted, audit, { split, repetitions: 2 })
  const result = await campaign.evaluateHeldPartitions(driver(), request, authority())
  const planned = (split.heldIn.tasks.length + split.heldOut.tasks.length) * 2
  expect(scripted.calls).toBe(planned)
  expect(result.executions).toMatchObject({ required: planned, completed: planned, withinLimits: planned, errorOrUnsupported: 0 })
})

it('keeps comparability across evaluator runs and breaks it when the plan or model changes', async () => {
  const split = splitTaskCatalog(catalog, { seed: 'core-comparable' })
  const run = (req: EvaluationRequestPort, d: ModelDriverPort) =>
    new CampaignEvaluator(catalog, evaluator(new Set()), audit, { split, repetitions: 1 }).evaluateHeldPartitions(d, req, authority())
  const base = await run(request, driver({ digest: 'a'.repeat(64) }))
  expect(areCampaignsComparable(base, await run(request, driver({ digest: 'a'.repeat(64) })))).toBe(true)
  expect(areCampaignsComparable(base, await run({ ...request, maxTokens: 512 }, driver({ digest: 'a'.repeat(64) })))).toBe(false)
  expect(areCampaignsComparable(base, await run(request, driver({ digest: 'b'.repeat(64) })))).toBe(false)
})

it('turns an evaluator failure into an interruption that keeps the consumed cost', async () => {
  const split = splitTaskCatalog(catalog, { seed: 'core-interrupt' })
  const target = split.heldIn.tasks[0]?.id
  if (target === undefined) throw new Error('fixture split has no held-in task')
  const campaign = new CampaignEvaluator(catalog, evaluator(new Set(), target), audit, { split, repetitions: 1 })
  const error = await campaign.evaluateHeldPartitions(driver(), request, authority()).then(() => undefined, (value: unknown) => value)
  expect(error).toBeInstanceOf(CampaignEvaluationError)
  const interrupted = error as CampaignEvaluationError
  expect(interrupted.cost.total).toBeGreaterThanOrEqual(7)
  expect(interrupted.interruption?.partition).toBe('heldIn')
  expect(interrupted.interruption?.executions.errorOrUnsupported).toBe(1)
})
