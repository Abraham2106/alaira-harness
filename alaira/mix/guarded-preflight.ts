import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { basename, join } from 'node:path'
import type { LauncherConfig } from '../../alaira-core/src/launcher/config.ts'
import { loadTaskCatalog } from '../../alaira-core/src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../alaira-core/src/tasks/partitions.ts'
import { EgressProxy } from '../eficiencia/egress/proxy.ts'
import { selectUpstream } from '../eficiencia/egress/upstream.ts'
import { digest, parseOutboundRequest } from '../eficiencia/egress/request.ts'
import { FixtureIndex } from '../eficiencia/egress/provenance.ts'
import type { EgressScope } from '../eficiencia/egress/policy.ts'
import { DEFAULT_CONTEXT_WINDOW, EvaluationEnvironment } from '../eficiencia/round/environment.ts'
import { openGenerationBudget } from '../eficiencia/round/persistent-budget.mjs'
import { startScriptedToolModel } from '../eficiencia/testing/scripted-model.mjs'

const CAP = 1_180_000
export const isMixCampaign = (c: LauncherConfig): boolean => c.run !== undefined &&
  (c.run.partitionSeed === 'agent-v1-mix' || basename(c.run.catalogDirectory) === 'agent-v1-mix' || /^dsh-api-v1-mix(?:-|$)/.test(c.campaignId))

/**
 * The official entry point can exercise the evaluation route without a key, proposer, held-out task or provider, for
 * the configured acting model and the context window its route declares.
 */
export async function preflightMix(root: string, c: LauncherConfig) {
  const run = c.run
  if (!run || !isMixCampaign(c) || c.model.provider !== 'openrouter') throw new Error('not a guarded mix configuration')
  const actingModel = c.model.model, contextWindow = c.model.contextWindow ?? DEFAULT_CONTEXT_WINDOW
  const catalog = loadTaskCatalog(run.catalogDirectory)
  const split = splitTaskCatalog(catalog, { seed: run.partitionSeed })
  const task = catalog.list().find(t => t.manifest.id === split.heldIn.tasks[0]?.id)
  if (!task || task.manifest.modality !== 'text' || typeof task.manifest.input.instructions !== 'string') throw new Error('mix held-in task unavailable')
  const instructions = task.manifest.input.instructions
  const parent = join(root, '.runtime/campaigns')
  mkdirSync(parent, { recursive: true })
  const dir = mkdtempSync(join(parent, 'mix-egress-rehearsal-'))
  const maxOutput = run.maxTokens ?? 4096
  const environment = new EvaluationEnvironment({ root, dir, model: actingModel, contextWindow, maxOutput, taskDeadlineMs: 300_000,
    baseDirectory: run.baseProfileDirectory, baseComponents: {}, change: {} })
  const local = [root, homedir()].flatMap(s => [s, s.replace(/\\/g, '/')])
  const seed: EgressScope = {
    task: task.manifest.id, arm: 'base', instructions, model: actingModel, maxTokens: maxOutput,
    toolsDigest: '', systemDigest: '', reminders: {}, skills: new Set(), fixtures: new FixtureIndex(task.manifest.input.fixtures),
    forbidden: { strings: [...local, userInfo().username, '.env.local', 'OPENROUTER_API_KEY', 'sk-or-'].filter(s => s.length > 3),
      patterns: [/Time sampled/, /\btime zone\b/i, /\b(?:America|Europe|Asia|Africa|Australia|Pacific|Atlantic|Indian|Etc)\/[A-Za-z_]+/] },
  }
  const model = await startScriptedToolModel()
  const audit = await new EgressProxy({ upstream: model.url, key: 'mock', log: join(dir, 'capture.jsonl'), mode: 'audit' }).start()
  let sample: string
  try {
    const sdk = environment.bind(audit.url, 'capture')
    const result = await audit.within(seed, () => sdk.evaluate(task, 'base'))
    if (result.result.status !== 'fulfilled' || !result.report.captured[0]) throw new Error('could not capture the audited mix baseline')
    sample = result.report.captured[0]
  } finally { audit.close(); model.close() }

  const first = parseOutboundRequest(sample, instructions)
  const reminders = (kind: string) => first.user.filter(m => m.kind === kind).map(m => m.text)
  if (first.model !== actingModel || first.maxTokens !== maxOutput || first.user.some(m => m.kind === 'unknown')) throw new Error('unexpected request shape')
  const scope: EgressScope = { ...seed, toolsDigest: first.toolsDigest, systemDigest: first.systemDigest, staticOptionsDigest: first.staticOptionsDigest,
    reminders: { 'session-context': new Set(reminders('session-context')), 'inherited-instructions': new Set(reminders('inherited-instructions')) },
    skills: new Set(first.user.flatMap(m => m.skills ?? [])), skillCatalogs: new Set(reminders('skill-catalog')) }
  const identity = digest(JSON.stringify([catalog.hash, split.splitsHash, task.manifestHash, actingModel, digest(environment.patches.base),
    first.toolsDigest, first.systemDigest, first.staticOptionsDigest, maxOutput, CAP]))
  // This intentionally exercises the conservative maximum reservation. The mock is the only trusted accounting source here.
  const upperBound = () => contextWindow + maxOutput
  const meter = openGenerationBudget(join(dir, 'token-reservations.jsonl'), { identity, cap: CAP, upperBound })
  const tiny = openGenerationBudget(join(dir, 'small-cap.jsonl'), { identity, cap: 1, upperBound })
  const upstream = await startScriptedToolModel()
  const proxy = await new EgressProxy({ upstream: upstream.url, key: 'mock', log: join(dir, 'enforced.jsonl') }).start()
  try {
    const sdk = environment.bind(proxy.url, 'guarded')
    const guarded = await proxy.within({ ...scope, meterGeneration: meter.reserve }, () => sdk.evaluate(task, 'base'))
    const verified = guarded.result.status === 'fulfilled' ? guarded.result.value : null
    if (!verified?.cost.complete || verified.policyAudit?.state !== 'complete' || guarded.report.blocked || guarded.report.forwarded < 2) {
      throw new Error('mix guarded baseline did not complete its audited multi-turn trajectory; see content-free enforced.jsonl')
    }
    const post = (body: string) => fetch(proxy.url + '/chat/completions', { method: 'POST', body })
    const count = upstream.requests.length
    const over = await proxy.within({ ...scope, meterGeneration: tiny.reserve }, () => post(sample))
    const body = JSON.parse(upstream.requests.at(-1)!)
    body.messages.push({ role: 'user', content: 'synthetic unrelated message ' + digest(identity) })
    const drift = await proxy.within({ ...scope, meterGeneration: meter.reserve }, () => post(JSON.stringify(body)))
    if (!over.report.budgetBlocked || over.report.forwarded || !drift.report.blocked || drift.report.forwarded || upstream.requests.length !== count) {
      throw new Error('a rejected request reached the mock provider')
    }
    const budget = meter.snapshot()
    if (budget.unsettled || budget.discrepant || budget.charged !== verified.cost.total) throw new Error('mock usage and reservations do not reconcile')
    const summary = { mode: 'loopback-only', partition: 'heldIn', tasks: 1, model: actingModel, officialVerdict: null, dir,
      requestCount: count, rejectedRequests: 2, budget, externalBlockers: ['provider usage accounting not verified', 'outbound manifest not authorized',
        'proposer and held-out not exercised'] }
    const disclosure = { scope: 'one held-in baseline rehearsal only; not authorization and not a live mix manifest',
      recipientIfLaterAuthorized: selectUpstream().host, model: actingModel, catalog: catalog.hash, heldInTasks: split.heldIn.tasks.length,
      task: { id: task.manifest.id, instructions: digest(instructions),
        fixtures: Object.entries(task.manifest.input.fixtures).map(([path, data]) => ({ path, sha256: digest(data) })) },
      options: first.staticOptionsDigest, tools: first.toolSchemas, messages: first.user.map(m => ({ kind: m.kind, sha256: digest(m.text) })),
      permittedToolResultsInRehearsal: 'local fixture-derived text only; provenance checked per request',
      notExercised: ['new candidate', 'external proposer', 'held-out', 'real provider accounting'] }
    writeFileSync(join(dir, 'local-disclosure.json'), JSON.stringify({ ...disclosure, digest: digest(JSON.stringify(disclosure)) }, null, 2) + '\n')
    writeFileSync(join(dir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n')
    return summary
  } finally { proxy.close(); upstream.close() }
}
