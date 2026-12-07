/**
 * Embedding host for an audited RSI campaign through DeepSeek Harness with a model by API.
 *
 *   node --experimental-transform-types --no-warnings alaira/rsi-auditado.mts <config.json> <provider.patch.yml>
 *
 * The host, not the CLI config, chooses the audited DSH deployment (compose.ts: `auditedDshEvaluator`). Tasks run as
 * `dsh --profile sdk` from source with the pinned audit, the tool policy and a bridge that authorizes only read-only
 * tools on workspace-relative paths. Only the key variable named by the provider patch is passed through; telemetry stays off.
 * The final summary separates a gate decision from an interruption before any decision.
 */
import { readFileSync } from 'node:fs'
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
const configPath = command, providerPatch = arg
if (!configPath) throw new Error('usage: rsi-auditado.mts <config.json> <provider.patch.yml>')
const config = parseLauncherConfig(readFileSync(configPath, 'utf8'))
if (isMixCampaign(config)) throw new Error('mix: unguarded route disabled; use --mix-preflight before approving live egress')
if (!providerPatch) throw new Error('usage: rsi-auditado.mts <config.json> <provider.patch.yml>')
// The provider patch names the key variable (OPENROUTER_API_KEY, AI_GATEWAY_API_KEY, ...); only that one reaches DSH.
const keyEnv = /^\s*apiKeyEnv:\s*([A-Z][A-Z0-9_]*)\s*$/m.exec(readFileSync(providerPatch, 'utf8'))?.[1]
if (!keyEnv) throw new Error('provider patch must name apiKeyEnv')
if (!process.env[keyEnv]?.trim()) throw new Error(keyEnv + ' must be set in the environment')
/** Locked bridge revision. v2 (default since 2026-12-06) stops path-checking grep's regex `pattern`; v1 reproduces
 * receipts recorded before that fix. Never mix receipts of both revisions in one comparison. */
const BRIDGE = process.env.ALAIRA_BRIDGE ?? 'v2'
if (BRIDGE !== 'v1' && BRIDGE !== 'v2') throw new Error('ALAIRA_BRIDGE must be v1 or v2')

/** Tools the audited deployment may authorize; everything else is denied and counted by R2. */
const READ_TOOLS = { read: 'read-only', glob: 'read-only', grep: 'read-only' } as const
const env: Record<string, string> = { DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED' }
for (const name of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', keyEnv]) {
  if (process.env[name]) env[name] = process.env[name]!
}
const evaluator = new DshSdkTaskEvaluator({
  launch: {
    nodePath: process.execPath,
    nodeArgs: ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/esm/index.mjs')).href],
    dshBin: join(root, 'apps/cli/src/bin.ts'),
    patches: [join(root, 'apps/cli/src/sdk-source.cordis.patch.yml'), resolve(providerPatch),
      join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml')],
    env: { ...env, TSX_TSCONFIG_PATH: join(root, 'apps/cli/tsconfig.json') },
  },
  workRoot: join(config.roots.evaluator, 'work'),
  timeouts: { initializeMs: 60_000, requestMs: 300_000 },
  // Resume across quota windows: replay complete results of identical evaluations (see replay-journal.ts).
  ...(process.env.ALAIRA_REPLAY_JOURNAL ? { replayJournal: resolve(process.env.ALAIRA_REPLAY_JOURNAL) } : {}),
  turnTimeoutMs: 1_800_000,
  isolatedAudit: {
    auditModule: join(root, 'packages/alaira/audit/src/index.ts'),
    policyModule: join(root, 'packages/alaira/tool-policy/src/index.ts'),
    lockedBridge: join(root, 'alaira-core/hosts-patches', BRIDGE === 'v1' ? 'sdk-workspace-evaluation-policy.mjs' : 'sdk-workspace-evaluation-policy-v2.mjs'),
    sdkServer: join(root, 'packages/sdk/server/src/index.ts'),
    // The bridge revision is part of the evaluator identity: one campaign (base and candidate) uses one revision.
    revision: BRIDGE === 'v1' ? 'rsi-auditado-v1' : 'rsi-auditado-v2',
    maxRecords: 10_000,
    classes: READ_TOOLS,
  },
})

const campaignDir = join(config.roots.evaluator, 'campaigns', config.campaignId)
let thrown: unknown
let output: Awaited<ReturnType<typeof runCampaignFromConfig>> | undefined
try {
  output = await runCampaignFromConfig(config, { auditedDshEvaluator: evaluator, auditedTaskConcurrency: 3 })
} catch (error) { thrown = error }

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

const interruption = steps.find(step => step.step === 'evaluation_interrupted' || step.step === 'baseline_incomplete')
const summary = {
  campaignId: config.campaignId,
  outcome: thrown !== undefined || interruption !== undefined ? 'interrupted-before-decision' : 'decided',
  ...(thrown === undefined ? {} : { error: thrown instanceof Error ? thrown.message : String(thrown) }),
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
