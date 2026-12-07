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
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { EgressProxy } from './eficiencia/egress/proxy.ts'
import { GuardedTaskEvaluator } from './eficiencia/egress/guarded-evaluator.ts'
import { startProposerGateway } from './eficiencia/egress/proposer-gateway.ts'
import { CREDENTIAL_MARKERS, loadUpstreamKey, selectUpstream } from './eficiencia/egress/upstream.ts'
import { auditedDshOptions } from './eficiencia/round/dsh-launch.ts'
import { DUMMY_KEY, EvaluationEnvironment, loopbackRoutePatch } from './eficiencia/round/environment.ts'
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
const { DshSdkTaskEvaluator } = await imp('alaira-core/src/hosts/dsh-sdk/index.ts')
const { SelfImprovingJournal } = await imp('alaira-core/src/loop/journal.ts')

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
if (isMixCampaign(config)) throw new Error('mix: unguarded route disabled; use --mix-preflight before approving live egress')
/** ALAIRA_CAMPAIGN_REHEARSAL=1: the upstream is the scripted loopback model; no key is read and nothing leaves the machine. */
const rehearsal = process.env.ALAIRA_CAMPAIGN_REHEARSAL === '1'
const upstream = selectUpstream()
const key = rehearsal ? 'rehearsal-local' : loadUpstreamKey(root, upstream)
/** Locked bridge revision. v2 (default since 2026-12-06) stops path-checking grep's regex `pattern`; v1 reproduces
 * receipts recorded before that fix. Never mix receipts of both revisions in one comparison. */
const BRIDGE = process.env.ALAIRA_BRIDGE ?? 'v2'
if (BRIDGE !== 'v1' && BRIDGE !== 'v2') throw new Error('ALAIRA_BRIDGE must be v1 or v2')

const gatewayDir = join(config.roots.evaluator, 'campaigns', config.campaignId, 'gateway')
mkdirSync(gatewayDir, { recursive: true })
// Same pinned surroundings as the efficiency rounds: a neutral empty home, UTC, no time context, workspace-relative
// presentation. Without them DSH shows the model absolute local paths, which differ per work tree and must not leave.
const home = join(gatewayDir, 'neutral-home')
for (const sub of ['AppData/Roaming', 'AppData/Local']) mkdirSync(join(home, sub), { recursive: true })
const overlay = join(gatewayDir, 'evaluation-context.yml')
writeFileSync(overlay, EvaluationEnvironment.overlayText(root))
// DSH gets the dummy key only; the real one never enters its environment.
const env: Record<string, string> = { DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', OPENROUTER_API_KEY: DUMMY_KEY, TZ: 'UTC',
  USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') }
for (const name of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP']) {
  if (process.env[name]) env[name] = process.env[name]!
}
const standIn = await startScriptedToolModel()
const upstreamStandIn = rehearsal ? await startScriptedToolModel({ allowDrafts: true }) : null
const captureProxy = await new EgressProxy({ upstream: standIn.url, key: 'loopback', log: join(gatewayDir, 'capture.jsonl'), mode: 'audit' }).start()
// Spacing between live provider requests (Vercel allows about 6 per minute). ALAIRA_GAP_MS overrides the 10 s default.
const GAP_MS = rehearsal ? 0 : Number(process.env.ALAIRA_GAP_MS ?? 10_000)
if (!Number.isSafeInteger(GAP_MS) || GAP_MS < 0 || GAP_MS > 120_000) throw new Error('ALAIRA_GAP_MS must be an integer from 0 to 120000')
const liveProxy = await new EgressProxy({ upstream: upstreamStandIn?.url ?? upstream.url, key, minGapMs: GAP_MS, log: join(gatewayDir, 'egress.jsonl') }).start()
const auditedEvaluator = (name: 'capture' | 'live', baseURL: string) => {
  const route = join(gatewayDir, name + '.route.yml')
  writeFileSync(route, loopbackRoutePatch(baseURL, config.model.model))
  return new DshSdkTaskEvaluator(auditedDshOptions({
    root,
    routePatch: route,
    extraPatches: [overlay],
    env,
    workRoot: join(config.roots.evaluator, name === 'live' ? 'work' : 'capture-work'),
    timeouts: { initializeMs: 240_000, requestMs: 300_000 },
    // Resume across quota windows: replay complete results of identical evaluations (see replay-journal.ts).
    ...(name === 'live' && process.env.ALAIRA_REPLAY_JOURNAL ? { replayJournal: resolve(process.env.ALAIRA_REPLAY_JOURNAL) } : {}),
    turnTimeoutMs: 1_800_000,
    bridge: BRIDGE,
    // The bridge revision is part of the evaluator identity: one campaign (base and candidate) uses one revision.
    revision: BRIDGE === 'v1' ? 'rsi-auditado-v1' : 'rsi-auditado-v2',
  }))
}
const local = (path: string) => [path, path.replace(/\\/g, '/')]
const forbiddenStrings = [...new Set([...CREDENTIAL_MARKERS, userInfo().username, ...local(homedir()), ...local(root), ...(rehearsal ? [] : [key])])]
  .filter(s => s.length > 3)
const evaluator = new GuardedTaskEvaluator({
  capture: auditedEvaluator('capture', captureProxy.url), live: auditedEvaluator('live', liveProxy.url), captureProxy, liveProxy,
  model: config.model.model, maxTokens: config.run?.maxTokens ?? null, upstreamHost: rehearsal ? 'loopback-rehearsal' : upstream.host,
  forbidden: { strings: forbiddenStrings, patterns: [/Time sampled/, /\btime zone\b/i] },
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

type Step = { roundNumber: number, step: string, payload: Record<string, any> }
let steps: Step[] = []
try {
  const journal = await SelfImprovingJournal.open(join(campaignDir, 'journal.sqlite'))
  steps = journal.readSteps().filter((row: { campaignId: string }) => row.campaignId === config.campaignId)
  journal.close()
} catch { /* A campaign that failed before opening its journal has no steps. */ }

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
const evaluation = (step: Step) => ({ cost: step.payload.cost, executions: step.payload.executions,
  policyAuditComplete: step.payload.policyAuditComplete, tasks: observed(step.payload.evaluationId) })

/** Messages of an error and its causes, outermost first (no stack traces, no request bodies). */
const errorChain = (e: unknown): string => e instanceof Error
  ? [e.message, ...(e.cause === undefined ? [] : [errorChain(e.cause)]), ...(e instanceof AggregateError ? e.errors.map(errorChain) : [])].join(' <- ')
  : String(e)
const interruption = steps.find(step => step.step === 'evaluation_interrupted' || step.step === 'baseline_incomplete')
const summary = {
  campaignId: config.campaignId,
  outcome: thrown !== undefined || interruption !== undefined ? 'interrupted-before-decision' : 'decided',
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
process.exitCode = summary.outcome === 'decided' ? 0 : 2
