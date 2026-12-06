/**
 * Composition root of an efficiency round (design and rules: alaira/eficiencia/README.md, EFICIENCIA-PROTOCOLO.md).
 *
 *   node --experimental-transform-types --no-warnings alaira/efficiency-round.mts alaira/eficiencia/rounds/<id>.json
 *
 * Wires: frozen plan → receipt store → evaluation environment → loopback preflight → authorization gate →
 * enforcing egress proxy → round runner. Nothing reaches the provider unless the preflight passed and
 * ALAIRA_EGRESS_AUTHORIZED equals the manifest digest and strict metering is installed. This build is loopback-only.
 * ALAIRA_EFF_REHEARSAL=1 replaces the provider with the scripted loopback model (no key is read); optional
 * ALAIRA_EFF_REHEARSAL_LIMIT=<n> and ALAIRA_EFF_REHEARSAL_TRANSIENT=1 simulate a 429 after n requests.
 */
import { mkdirSync, readFileSync } from 'node:fs'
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
import { freezePlan, parseRoundSpec } from './eficiencia/round/plan.ts'
import { runPreflight } from './eficiencia/round/preflight.ts'
import { acquireRoundLock, ReceiptStore } from './eficiencia/round/receipts.ts'
import { toAttempt } from './eficiencia/round/attempt.ts'
import { EXIT_CODE, runRound, type Terminal } from './eficiencia/round/runner.ts'
import { startScriptedToolModel } from './eficiencia/testing/scripted-model.mjs'

const MODEL = 'stealth/tinsel-alpha', MAX_OUTPUT = 4096, TASK_TOKEN_BUDGET = 120_000, TASK_DEADLINE_MS = 600_000, GAP_MS = 4000

const root = resolve(process.env.ALAIRA_ROOT ?? process.cwd())
const rehearsal = process.env.ALAIRA_EFF_REHEARSAL === '1'
const spec = parseRoundSpec(JSON.parse(readFileSync(process.argv[2]!, 'utf8')))
const dir = join(root, '.runtime/efficiency', spec.id)
mkdirSync(dir, { recursive: true })
process.once('exit', acquireRoundLock(join(dir, 'launcher.lock')))

const catalog = loadTaskCatalog(join(root, 'alaira-core/catalogs/agent-v1-hard'))
const split = splitTaskCatalog(catalog, { seed: 'agent-v1-hard' })
const tasks: string[] = split[spec.partition].tasks.map((t: { id: string }) => t.id)
const definitions = new Map(catalog.list().map((t: any) => [t.manifest.id as string, t]))
const environment = new EvaluationEnvironment({ root, dir, model: MODEL, maxOutput: MAX_OUTPUT, taskDeadlineMs: TASK_DEADLINE_MS,
  baseComponents: spec.baseComponents, change: spec.change })
const plan = freezePlan(dir, { version: 3, round: spec.id, partition: spec.partition, repetition: spec.repetition, tasks, model: MODEL,
  maxOutput: MAX_OUTPUT, taskTokenBudget: TASK_TOKEN_BUDGET, change: spec.change, baseComponents: spec.baseComponents,
  ...(spec.developmentRounds ? { developmentRounds: spec.developmentRounds } : {}),
  pins: { catalog: catalog.hash, splits: split.splitsHash, ...EvaluationEnvironment.pins(root),
    effectiveBase: sha256(environment.patches.base), effectiveCandidate: sha256(environment.patches.candidate),
    deadlineMs: String(TASK_DEADLINE_MS), pacingMs: String(GAP_MS) }, ...(rehearsal ? { rehearsal: true as const } : {}) })
const store = new ReceiptStore(join(dir, 'receipts.jsonl'), plan.digest)

const key = 'rehearsal-local'
const local = (path: string) => [path, path.replace(/\\/g, '/')]
const forbidden: ForbiddenContent = {
  strings: [...new Set(['sk-or-', '.env.local', 'OPENROUTER_API_KEY', userInfo().username, ...local(homedir()), ...local(root)])]
    .filter(s => s.length > 3),
  patterns: [/Time sampled/, /\btime zone\b/i, /\b(?:America|Europe|Asia|Africa|Australia|Pacific|Atlantic|Indian|Etc)\/[A-Za-z_]+/],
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

if (!rehearsal) finish('awaiting-budget-enforcement', { reason: 'strict provider-side input and output bounds are not configured' })
const standIn = await startScriptedToolModel({
  ...(process.env.ALAIRA_EFF_REHEARSAL_LIMIT ? { limit: Number(process.env.ALAIRA_EFF_REHEARSAL_LIMIT) } : {}),
  transient: process.env.ALAIRA_EFF_REHEARSAL_TRANSIENT === '1' })
const proxy = await new EgressProxy({ upstream: standIn.url, key, log: join(dir, 'egress.jsonl') }).start()
const bound = environment.bind(proxy.url, 'run')
try {
  const outcome = await runRound({
    tasks, store, taskTokenBudget: TASK_TOKEN_BUDGET, pause: () => new Promise(r => setTimeout(r, rehearsal ? 0 : GAP_MS)),
    attempt: async (attemptKey, remainingTokens) => {
      const started = performance.now()
      // Only the stand-in has a trusted 2-token upper bound here (including the input).
      const envelope = createGenerationEnvelope(remainingTokens, () => 2)
      const { result, report } = await proxy.within({ ...preflight.scopeFor(attemptKey.task, attemptKey.arm), reserveGeneration: envelope.reserve },
        () => bound.evaluate(definitions.get(attemptKey.task), attemptKey.arm))
      const failure = result.status === 'rejected' && isCostBearingError(result.reason) ? result.reason.cost : undefined
      return toAttempt({ key: attemptKey, result, egress: report, wallMs: Math.round(performance.now() - started), deadlineMs: TASK_DEADLINE_MS,
        observation: bound.lastObservation(), ...(failure ? { failureCost: failure } : {}) })
    },
  })
  console.log(JSON.stringify(outcome))
  process.exitCode = EXIT_CODE[outcome.terminal]
} finally { proxy.close(); standIn?.close() }
