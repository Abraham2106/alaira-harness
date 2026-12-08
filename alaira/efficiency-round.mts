/**
 * Composition root of an efficiency round (design and rules: alaira/eficiencia/README.md, EFICIENCIA-PROTOCOLO.md).
 *
 *   node --experimental-transform-types --no-warnings alaira/efficiency-round.mts alaira/eficiencia/rounds/<id>.json
 *
 * Wires: frozen plan → receipt store → evaluation environment → loopback preflight → authorization gate →
 * enforcing egress proxy → round runner. Nothing reaches the provider unless the preflight passed and
 * ALAIRA_EGRESS_AUTHORIZED equals the manifest digest and request usage is recorded. ALAIRA_EFF_MEASURE_ONLY=1 selects an uncapped plan.
 * ALAIRA_EFF_REHEARSAL=1 replaces the provider with the scripted loopback model (no key is read); optional
 * ALAIRA_EFF_REHEARSAL_LIMIT=<n> and ALAIRA_EFF_REHEARSAL_TRANSIENT=1 simulate a 429 after n requests;
 * ALAIRA_EFF_REHEARSAL_PAGED=1 makes the stand-in page through READ and use several tools in one turn.
 */
import { openUsageLedger } from './eficiencia/round/measure-only.mjs'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { join, resolve } from 'node:path'
import { loadTaskCatalog } from '../alaira-core/src/tasks/catalog.ts'
import { splitTaskCatalog } from '../alaira-core/src/tasks/partitions.ts'
import { isCostBearingError } from '../alaira-core/src/tasks/ports.ts'
import { checkHeldOutPrerequisites } from './efficiency-report.mjs'
import { createGenerationEnvelope } from './eficiencia/round/budget.mjs'
import { sha256 } from './eficiencia/round/evidence.mjs'
import { EgressProxy } from './eficiencia/egress/proxy.ts'
import type { ForbiddenContent } from './eficiencia/egress/policy.ts'
import { EvaluationEnvironment } from './eficiencia/round/environment.ts'
import { freezePlan, parseRoundSpec, selectRoundTasks } from './eficiencia/round/plan.ts'
import { runPreflight } from './eficiencia/round/preflight.ts'
import { acquireRoundLock, ReceiptStore } from './eficiencia/round/receipts.ts'
import { toAttempt } from './eficiencia/round/attempt.ts'
import { EXIT_CODE, runRound, type Terminal } from './eficiencia/round/runner.ts'
import { startScriptedToolModel } from './eficiencia/testing/scripted-model.mjs'
import { CREDENTIAL_MARKERS, CREDENTIAL_PATTERNS, loadUpstreamKey, selectUpstream } from './eficiencia/egress/upstream.ts'

const MODEL = 'stealth/tinsel-alpha', MAX_OUTPUT = 4096, TASK_TOKEN_BUDGET = 120_000, TASK_DEADLINE_MS = 600_000
// Spacing between provider requests and between attempts (pinned in the plan). ALAIRA_EFF_GAP_MS overrides the 4 s default.
const GAP_MS = Number(process.env.ALAIRA_EFF_GAP_MS ?? 4000)
if (!Number.isSafeInteger(GAP_MS) || GAP_MS < 0 || GAP_MS > 120_000) throw new Error('ALAIRA_EFF_GAP_MS must be an integer from 0 to 120000')

const root = resolve(process.env.ALAIRA_ROOT ?? process.cwd())
const upstream = selectUpstream()
const rehearsal = process.env.ALAIRA_EFF_REHEARSAL === '1'
const measureOnly = process.env.ALAIRA_EFF_MEASURE_ONLY === '1'
const spec = parseRoundSpec(JSON.parse(readFileSync(process.argv[2]!, 'utf8')))
const dir = join(root, '.runtime/efficiency', spec.id)
mkdirSync(dir, { recursive: true })
process.once('exit', acquireRoundLock(join(dir, 'launcher.lock')))

const catalog = loadTaskCatalog(join(root, 'alaira-core/catalogs/agent-v1-hard'))
const split = splitTaskCatalog(catalog, { seed: 'agent-v1-hard' })
const tasks = selectRoundTasks(spec, split[spec.partition].tasks.map((t: { id: string }) => t.id))
const definitions = new Map(catalog.list().map((t: any) => [t.manifest.id as string, t]))
const environment = new EvaluationEnvironment({ root, dir, model: MODEL, ...(measureOnly ? {} : { maxOutput: MAX_OUTPUT }), taskDeadlineMs: TASK_DEADLINE_MS,
  baseComponents: spec.baseComponents, change: spec.change })
const plan = freezePlan(dir, { version: 3, round: spec.id, partition: spec.partition, repetition: spec.repetition, tasks, model: MODEL,
  maxOutput: measureOnly ? null : MAX_OUTPUT, taskTokenBudget: measureOnly ? null : TASK_TOKEN_BUDGET, change: spec.change, baseComponents: spec.baseComponents,
  ...(spec.developmentRounds ? { developmentRounds: spec.developmentRounds } : {}),
  pins: { catalog: catalog.hash, splits: split.splitsHash, ...EvaluationEnvironment.pins(root),
    effectiveBase: sha256(environment.patches.base), effectiveCandidate: sha256(environment.patches.candidate),
    deadlineMs: String(TASK_DEADLINE_MS), pacingMs: String(GAP_MS),
    // OpenRouter rounds keep their original identity; any other provider is a different identity.
    ...(upstream.id === 'openrouter' ? {} : { provider: upstream.host }),
    ...(measureOnly ? { usageLedger: sha256(readFileSync(join(root,'alaira/eficiencia/round/measure-only.mjs'))) } : {}) }, ...(rehearsal ? { rehearsal: true as const } : {}) })
const store = new ReceiptStore(join(dir, 'receipts.jsonl'), plan.digest)

const local = (path: string) => [path, path.replace(/\\/g, '/')]
const forbidden: ForbiddenContent = {
  strings: [...new Set([...CREDENTIAL_MARKERS, userInfo().username, ...local(homedir()), ...local(root)])]
    .filter(s => s.length > 3),
  patterns: [...CREDENTIAL_PATTERNS, /Time sampled/, /\btime zone\b/i, /\b(?:America|Europe|Asia|Africa|Australia|Pacific|Atlantic|Indian|Etc)\/[A-Za-z_]+/],
}

const finish = (terminal: Terminal, details: Record<string, unknown> = {}) => {
  store.close(terminal, { completePairs: store.completePairs(tasks), of: tasks.length, ...details })
  console.log(JSON.stringify({ terminal, ...details }))
  process.exit(EXIT_CODE[terminal])
}

if (plan.partition === 'heldOut' && !checkHeldOutPrerequisites(spec.developmentRounds, plan, root)) {
  finish('preflight-failed', { reason: 'held-out requires two independent passing development rounds' })
}
const preflight = await runPreflight({ root, dir, plan, environment, forbidden,
  catalog: { get: id => definitions.get(id), ids: () => [...definitions.keys()] } })
console.log(JSON.stringify({ preflight: preflight.checks, manifestDigest: preflight.manifestDigest }))
if (!preflight.passed) finish('preflight-failed', { checks: preflight.checks })
if (!rehearsal && process.env.ALAIRA_EGRESS_AUTHORIZED !== preflight.manifestDigest) {
  finish('awaiting-authorization', { manifestDigest: preflight.manifestDigest, manifest: join(dir, 'outbound-manifest.json') })
}

if (!rehearsal && !measureOnly) finish('awaiting-budget-enforcement', { reason: 'strict provider-side input and output bounds are not configured' })
let key = 'rehearsal-local'
if (!rehearsal) {
  key = loadUpstreamKey(root, upstream)
}
const standIn = rehearsal ? await startScriptedToolModel({
  ...(process.env.ALAIRA_EFF_REHEARSAL_LIMIT ? { limit: Number(process.env.ALAIRA_EFF_REHEARSAL_LIMIT) } : {}),
  transient: process.env.ALAIRA_EFF_REHEARSAL_TRANSIENT === '1', paged: process.env.ALAIRA_EFF_REHEARSAL_PAGED === '1' }) : null
const proxy = await new EgressProxy({ upstream: standIn?.url ?? upstream.url, key, minGapMs: rehearsal ? 0 : GAP_MS, log: join(dir, 'egress.jsonl') }).start()
const bound = environment.bind(proxy.url, 'run')
try {
  const outcome = await runRound({
    tasks, store, taskTokenBudget: plan.taskTokenBudget, pause: () => new Promise(r => setTimeout(r, rehearsal ? 0 : GAP_MS)),
    attempt: async (attemptKey, remainingTokens) => {
      const started = performance.now()
      const { task, arm } = attemptKey
      const scope = preflight.scopeFor(task, arm)
      const ledger = measureOnly ? openUsageLedger(join(dir, task + '.' + arm + '.usage.jsonl'), plan.digest + ':' + task + ':' + arm) : null
      const before = ledger?.snapshot()
      const priorSpend = store.observed(task, arm).reduce((sum, r) => sum + (r.cost?.total ?? 0), 0)
      if (before && (before.unknown || before.total !== priorSpend)) throw new Error('usage is not reconciled for ' + task + ' ' + arm)
      const metering = ledger ? { meterGeneration: ledger.dispatch } :
        { reserveGeneration: createGenerationEnvelope(remainingTokens!, () => 2).reserve }
      const liveForbidden = rehearsal ? scope.forbidden : { ...scope.forbidden, strings: [...scope.forbidden.strings, key] }
      const { result, report } = await proxy.within({ ...scope, ...metering, forbidden: liveForbidden }, () => bound.evaluate(definitions.get(task), arm))
      const failure = result.status === 'rejected' && isCostBearingError(result.reason) ? result.reason.cost : undefined
      const mapped = toAttempt({ key: attemptKey, result, egress: report, wallMs: Math.round(performance.now() - started), deadlineMs: TASK_DEADLINE_MS,
        observation: bound.lastObservation(), ...(failure ? { failureCost: failure } : {}) })
      if (!ledger || !before) return mapped
      const after = ledger.snapshot()
      const cost = { unit: 'tokens' as const, total: after.total - before.total,
        modelCalls: after.settled - before.settled - (report.rateLimit ? 1 : 0), complete: after.unknown === 0 }
      if (mapped.signal === 'ok' && (!cost.complete || !mapped.receipt.cost?.complete ||
        cost.total !== mapped.receipt.cost.total || cost.modelCalls !== mapped.receipt.cost.modelCalls)) {
        return { signal: 'infra' as const, receipt: { ...mapped.receipt, cost: { ...cost, complete: false },
          status: 'infra' as const, category: 'usage-not-reconciled' } }
      }
      return { ...mapped, receipt: { ...mapped.receipt, cost } }
    },
  })
  console.log(JSON.stringify(outcome))
  process.exitCode = EXIT_CODE[outcome.terminal]
} finally { proxy.close(); standIn?.close() }
