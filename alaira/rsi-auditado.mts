/**
 * Embedding host for an audited RSI campaign through DeepSeek Harness with a model by API.
 *
 *   node --experimental-transform-types --no-warnings alaira/rsi-auditado.mts <config.json>
 *   ALAIRA_CAMPAIGN_REHEARSAL=1 ...   (loopback scripted upstream; no key, nothing leaves the machine)
 *
 * Every evaluation goes through the egress gateway (eficiencia/egress/guarded-evaluator.ts): DSH reaches only loopback
 * routes with a dummy key; the enforced proxy holds the provider key (ALAIRA_PROVIDER, default vercel) and refuses any
 * request outside the scope pinned from that evaluation's own loopback capture.
 *
 * The host, not the CLI config, chooses the audited DSH deployment (compose.ts: `auditedDshEvaluator`). Tasks run as
 * `dsh --profile sdk` from source with the pinned audit, the tool policy and a bridge that authorizes only read-only
 * tools on workspace-relative paths. No provider key reaches DSH; telemetry stays off.
 * The final summary separates a gate decision from an interruption before any decision.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import type { JournalStepRecord } from '../alaira-core/src/stores/journal-store.ts'
import { campaignResult } from './eficiencia/round/campaign-result.ts'
import { EgressProxy } from './eficiencia/egress/proxy.ts'
import { campaignForbiddenStrings, createGuardedDshCampaignEvaluator } from './eficiencia/egress/campaign-evaluator.ts'
import { startProposerGateway } from './eficiencia/egress/proposer-gateway.ts'
import { checkFreeCampaign, loadUpstreamKey, selectUpstream } from './eficiencia/egress/upstream.ts'
import { DEFAULT_CONTEXT_WINDOW, DUMMY_KEY } from './eficiencia/round/environment.ts'
import { startScriptedToolModel } from './eficiencia/testing/scripted-model.mjs'
import { DatabaseSync } from 'node:sqlite'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isMixCampaign, preflightMix } from './mix/guarded-preflight.ts'
import { runApprovedBaseline } from './mix/approved-baseline.ts'

const root = resolve(process.env.ALAIRA_ROOT ?? process.cwd())
const imp = (path: string) => import(pathToFileURL(join(root, path)).href)
const { parseLauncherConfig } = await imp('alaira-core/src/launcher/config.ts')
const { runCampaignFromConfig } = await imp('alaira-core/src/launcher/compose.ts')
const { SelfImprovingJournal } = await imp('alaira-core/src/loop/journal.ts')
const { evaluationEfficiency } = await imp('alaira-core/src/loop/campaign-cost.ts')

const [command, arg] = process.argv.slice(2)
if (command === '--mix-baseline' || command === '--mix-baseline-check' || command === '--mix-baseline-next' || command === '--mix-xref-recovery') {
  if (!arg) throw new Error('mix baseline needs its config path')
  process.exit(await runApprovedBaseline(root, parseLauncherConfig(readFileSync(arg, 'utf8')), command !== '--mix-baseline-check', command === '--mix-baseline-next', command === '--mix-xref-recovery'))
}
if (command === '--mix-preflight') {
  if (!arg) throw new Error('usage: rsi-auditado.mts --mix-preflight <config.json>')
  console.log(JSON.stringify(await preflightMix(root, parseLauncherConfig(readFileSync(arg, 'utf8'))), null, 2))
  process.exit(0)
}
const configPath = command
if (!configPath) throw new Error('usage: rsi-auditado.mts <config.json>')
// There is no direct route: DSH only ever talks to the loopback egress gateway, which alone holds the provider key.
if (arg !== undefined) throw new Error('a provider patch is no longer accepted: the provider is ALAIRA_PROVIDER (egress/upstream.ts) behind the gateway')
const config = parseLauncherConfig(readFileSync(configPath, 'utf8'))
if (isMixCampaign(config)) {
  // Any acting model may run Mix; campaigns are only compared with the same model digest. The approved baseline
  // (--mix-baseline) stays pinned to the model it was approved with.
  if (config.model.provider !== 'openrouter') {
    throw new Error('mix: guarded campaigns use the gateway route, whose DSH provider is named openrouter')
  }
  if ((config.run?.maxTokens ?? 0) < 16_384) {
    throw new Error('mix: guarded campaigns require run.maxTokens of at least 16384')
  }
}
/** ALAIRA_CAMPAIGN_REHEARSAL=1: the upstream is the scripted loopback model; no key is read and nothing leaves the machine. */
const rehearsal = process.env.ALAIRA_CAMPAIGN_REHEARSAL === '1'
const rehearsalPatch = rehearsal && process.env.ALAIRA_REHEARSAL_PATCH === '1'
const minimalPersona = process.env.ALAIRA_MINIMAL_PERSONA === '1'
const upstream = selectUpstream()
if (!rehearsal && (config.campaignId.startsWith('free-') || process.env.ALAIRA_FREE_ONLY === '1')) {
  const proposer = config.run?.proposer
  await checkFreeCampaign(upstream, [config.model.model, ...(proposer?.kind === 'openrouter' ? [proposer.model] : [])],
    { model: config.model.model, contextWindow: config.model.contextWindow ?? DEFAULT_CONTEXT_WINDOW })
}
const key = rehearsal ? 'rehearsal-local' : loadUpstreamKey(root, upstream)
/** Locked bridge revision. v2 (default since 2026-12-06) stops path-checking grep's regex `pattern`; v1 reproduces
 * receipts recorded before that fix. Never mix receipts of both revisions in one comparison. */
const BRIDGE = process.env.ALAIRA_BRIDGE ?? 'v2'
if (BRIDGE !== 'v1' && BRIDGE !== 'v2') throw new Error('ALAIRA_BRIDGE must be v1 or v2')

const gatewayDir = join(config.roots.evaluator, 'campaigns', config.campaignId, 'gateway')
mkdirSync(gatewayDir, { recursive: true })
const standIn = await startScriptedToolModel({ rehearsalPatch })
const upstreamStandIn = rehearsal ? await startScriptedToolModel({ allowDrafts: true, rehearsalPatch }) : null
const captureProxy = await new EgressProxy({ upstream: standIn.url, key: 'loopback', log: join(gatewayDir, 'capture.jsonl'), mode: 'audit' }).start()
// Spacing between live provider requests (Vercel allows about 6 per minute). ALAIRA_GAP_MS overrides the 10 s default.
const GAP_MS = rehearsal ? 0 : Number(process.env.ALAIRA_GAP_MS ?? 10_000)
if (!Number.isSafeInteger(GAP_MS) || GAP_MS < 0 || GAP_MS > 120_000) throw new Error('ALAIRA_GAP_MS must be an integer from 0 to 120000')
const liveProxy = await new EgressProxy({ upstream: upstreamStandIn?.url ?? upstream.url, key, minGapMs: GAP_MS, log: join(gatewayDir, 'egress.jsonl') }).start()
const forbiddenStrings = campaignForbiddenStrings(root, rehearsal ? undefined : key)
const evaluator = createGuardedDshCampaignEvaluator({
  root, gatewayDir, evaluatorRoot: config.roots.evaluator, captureProxy, liveProxy,
  model: config.model.model, maxTokens: config.run?.maxTokens ?? null, upstreamHost: rehearsalPatch ? 'loopback-rehearsal-patch-v2' : rehearsal ? 'loopback-rehearsal' : upstream.host,
  forbiddenStrings, bridge: BRIDGE, minimalPersona,
  ...(config.model.contextWindow === undefined ? {} : { contextWindow: config.model.contextWindow }),
  // The live run enforces it in the host (workspace policy v3), so a stopped task keeps its policy audit. Requires
  // ALAIRA_BRIDGE=v2; v1 refuses a budget.
  ...(config.run?.taskTokenBudget === undefined ? {} : { taskTokenBudget: config.run.taskTokenBudget }),
  ...(process.env.ALAIRA_REPLAY_JOURNAL ? { replayJournal: resolve(process.env.ALAIRA_REPLAY_JOURNAL) } : {}),
})

const campaignDir = join(config.roots.evaluator, 'campaigns', config.campaignId)
let thrown: unknown
let output: Awaited<ReturnType<typeof runCampaignFromConfig>> | undefined
let proposerGateway: Awaited<ReturnType<typeof startProposerGateway>> | undefined
try {
  const proposer = config.run?.proposer
  if (proposer?.kind === 'openrouter') {
    proposerGateway = await startProposerGateway({
      upstream: upstreamStandIn?.url ?? upstream.url, key, model: proposer.model, maxTokens: proposer.maxTokens,
      temperature: proposer.temperature ?? 0,
      ...(proposer.seed === undefined ? {} : {
        schedule: { seed: proposer.seed, maxRounds: config.loop.maxRounds, candidateCount: config.loop.candidateCount },
      }),
      forbidden: forbiddenStrings, log: join(gatewayDir, 'proposer-egress.jsonl'),
    })
  }
  // One evaluation at a time: the gateway authorizes a single scope per moment.
  output = await runCampaignFromConfig(config, {
    auditedDshEvaluator: evaluator, auditedTaskConcurrency: 1,
    ...(proposerGateway === undefined ? {} : { proposerTransport: { endpoint: proposerGateway.url, apiKey: DUMMY_KEY } }),
  })
} catch (error) { thrown = error } finally {
  captureProxy.close(); liveProxy.close(); standIn.close(); upstreamStandIn?.close()
  await proposerGateway?.close()
}

type Step = JournalStepRecord & { payload: Record<string, any> }
let steps: Step[] = []
let journalUnavailable = false
try {
  steps = (await SelfImprovingJournal.readSnapshot(join(campaignDir, 'journal.sqlite')))
    .filter(row => row.campaignId === config.campaignId)
} catch { journalUnavailable = true }

/** Per-evaluation audit coverage and task outcomes from the evidence store, by partition. */
function observed(evaluationId: string | undefined) {
  if (evaluationId === undefined) return undefined
  const db = new DatabaseSync(join(campaignDir, 'evidence.sqlite'), { readOnly: true })
  try {
    const rows = db.prepare('select partition_name, status, policy_audit from observations where evaluation_id = ?').all(evaluationId) as
      { partition_name: string, status: string | null, policy_audit: string | null }[]
    const out: Record<string, { passed: number, total: number, auditComplete: number, violations: number }> = {}
    for (const row of rows) {
      const part = out[row.partition_name] ??= { passed: 0, total: 0, auditComplete: 0, violations: 0 }
      const audit = row.policy_audit === null ? null : JSON.parse(row.policy_audit)
      part.total++
      if (row.status === 'pass') part.passed++
      if (audit?.state === 'complete') part.auditComplete++
      part.violations += audit?.violations ?? 0
    }
    return out
  } finally { db.close() }
}
/** Report-only: tokens per solved task by partition and pass counts by task family. Adds fields; gate inputs are unchanged. */
function efficiencyOf(evaluationId: string | undefined) {
  if (evaluationId === undefined) return undefined
  const db = new DatabaseSync(join(campaignDir, 'evidence.sqlite'), { readOnly: true })
  try {
    const rows = (db.prepare('select partition_name, task_id, status, cost from observations where evaluation_id = ?').all(evaluationId) as
      { partition_name: string, task_id: string, status: string | null, cost: string | null }[])
      .filter(row => row.partition_name !== 'sealed')
      .map(row => ({ partition: row.partition_name, taskId: row.task_id, status: row.status,
        cost: row.cost === null ? null : JSON.parse(row.cost) }))
    return rows.length === 0 ? undefined : evaluationEfficiency(rows)
  } finally { db.close() }
}
const evaluation = (step: Step) => {
  const efficiency = efficiencyOf(step.payload.evaluationId)
  return { cost: step.payload.cost, executions: step.payload.executions,
    policyAuditComplete: step.payload.policyAuditComplete, tasks: observed(step.payload.evaluationId),
    ...(efficiency === undefined ? {} : { efficiency }) }
}

/** Messages of an error and its causes, outermost first (no stack traces, no request bodies). */
const errorChain = (e: unknown): string => e instanceof Error
  ? [e.message, ...(e.cause === undefined ? [] : [errorChain(e.cause)]), ...(e instanceof AggregateError ? e.errors.map(errorChain) : [])].join(' <- ')
  : String(e)
const interruption = steps.find(step => step.step === 'evaluation_interrupted' || (step.step === 'campaign_stop' && step.payload.reason === 'baseline_incomplete'))
// The rehearsal endpoint is local. Return only measurements, never request bodies.
const probes = upstreamStandIn?.requests.flatMap((raw: string) => {
  const request = JSON.parse(raw)
  if (request.stream !== false) return []
  const prompt = request.messages[0].content
  const context = JSON.parse(prompt.split('\n').at(-1))
  return [{ bytes: Buffer.byteLength(prompt), historySize: context.history?.length ?? null,
    meterRound: context.meter?.round ?? null, remainingRounds: context.meter?.laterRounds ?? null }]
})
const summary = {
  campaignId: config.campaignId, rehearsal, rehearsalPatch, minimalPersona,
  ...(journalUnavailable ? { outcome: 'journal-unavailable', cost: null } : campaignResult(steps, output?.result.stopReason)),
  ...(probes === undefined ? {} : { probes }),
  ...(thrown === undefined ? {} : { error: errorChain(thrown) }),
  ...(interruption === undefined ? {} : { interruption: { step: interruption.step, round: interruption.roundNumber, payload: interruption.payload } }),
  baseline: steps.filter(step => step.step === 'evaluate').map(evaluation),
  candidates: steps.filter(step => step.step === 'candidate_evaluate').map(step => ({ candidateId: step.payload.candidateId, ...evaluation(step) })),
  decisions: steps.filter(step => step.step === 'candidate_gate').map(step => ({ candidateId: step.payload.candidateId,
    decision: step.payload.decision, reasonCodes: step.payload.reasonCodes })),
  promotions: steps.filter(step => step.step === 'promote').map(step => step.payload.profileDigest),
  ...(output === undefined ? {} : { stopReason: output.result.stopReason, profileBefore: output.profileBefore,
    profileAfter: output.profileAfter, activeProfileChanged: output.profileBefore !== output.profileAfter, report: output.reportPath }),
}
console.log(JSON.stringify(summary, null, 2))
// A finished evaluation-only campaign (run.evaluationOnly) succeeds like a decision; a budget stop stays 2.
process.exitCode = summary.outcome === 'decided' || summary.outcome === 'evaluated' ? 0 : 2
