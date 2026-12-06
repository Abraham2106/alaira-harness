/**
 * Efficiency round: one frozen harness change against the fixed base on agent-v1-hard, paired per task, measured in
 * quota windows. Evidence of efficiency only; it never promotes a profile (promotion stays with R1–R5 in campaigns).
 *
 *   node --experimental-transform-types --no-warnings alaira/efficiency-round.mts <round.json>
 *
 * round.json (frozen before measuring; its digest is the round identity):
 *   { "id": "eff-r1", "change": { "contextBoundary": true }, "partition": "heldIn" | "heldOut", "repetition": 1 }
 * Arms per task, order alternating by task index: base (base prompt, no components) and candidate (base prompt plus
 * exactly the round's component). Control "base with more attempts": when a base attempt fails verification, one more
 * base attempt runs if the task's token budget (pre-registered, below) still has room. The sealed partition never runs.
 * Receipts: .runtime/efficiency/<id>/receipts.jsonl. A rerun skips every (task, arm, attempt) already complete under the
 * same plan digest; incomplete or infrastructure rows are retried. All keys exhausted → stops with state quota-exhausted.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DshSdkTaskEvaluator } from '../alaira-core/src/hosts/dsh-sdk/index.ts'
import { parseHarnessComponents, profilePatchText, profilePersonaSuffix } from '../alaira-core/src/hosts/dsh-sdk/profile-patch.ts'
import { loadTaskCatalog } from '../alaira-core/src/tasks/catalog.ts'
import { splitTaskCatalog } from '../alaira-core/src/tasks/partitions.ts'
import { isCostBearingError } from '../alaira-core/src/tasks/ports.ts'

const root = resolve(process.env.ALAIRA_ROOT ?? process.cwd())
const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
const round = JSON.parse(readFileSync(process.argv[2], 'utf8'))
// Rehearsal only: a loopback mock replaces the provider and no key is read.
const REHEARSAL = process.env.ALAIRA_EFF_REHEARSAL_URL
if (REHEARSAL !== undefined && !/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(REHEARSAL)) throw Error('rehearsal URL must be loopback')
if (!/^[a-z0-9-]{1,40}$/.test(round.id) || !['heldIn', 'heldOut'].includes(round.partition)) throw Error('round: bad id or partition (sealed never runs)')
const change = parseHarnessComponents(round.change)
if (Object.keys(change).length !== 1) throw Error('round: exactly one harness change per round')
const baseComponents = parseHarnessComponents(round.baseComponents ?? {})

// Pre-registered (EFICIENCIA-PROTOCOLO.md): per-task budget for the control's extra attempt, model, output cap.
const TASK_TOKEN_BUDGET = 120_000, MAX_OUTPUT = 4096, MODEL = 'stealth/tinsel-alpha', TASK_DEADLINE_MS = 600_000, GAP_MS = 4000
const catalogDir = join(root, 'alaira-core/catalogs/agent-v1-hard')
const catalog = loadTaskCatalog(catalogDir)
const split = splitTaskCatalog(catalog, { seed: 'agent-v1-hard' })
const ids: string[] = split[round.partition as 'heldIn' | 'heldOut'].tasks.map((t: { id: string }) => t.id)
const byId = new Map(catalog.list().map((t: any) => [t.manifest.id, t]))
const persona = profilePersonaSuffix(join(root, 'alaira/campanas/dsh-api-v1/base'), [{ path: 'userland/prompts/base.txt' }])
const patches = { base: profilePatchText(persona, baseComponents), candidate: profilePatchText(persona, { ...baseComponents, ...change }) }
const bridgeFile = join(root, 'alaira-core/hosts-patches/sdk-workspace-evaluation-policy-v2.mjs')
const plan = { version: 1, ...(REHEARSAL ? { rehearsal: true } : {}), round: round.id, partition: round.partition, repetition: round.repetition ?? 1, tasks: ids,
  catalogHash: catalog.hash, splitsHash: split.splitsHash, model: MODEL, taskTokenBudget: TASK_TOKEN_BUDGET, maxOutput: MAX_OUTPUT,
  arms: { base: sha(patches.base), candidate: sha(patches.candidate) }, change, baseComponents,
  bridge: { revision: 'v2', sha: sha(readFileSync(bridgeFile)) }, noShell: sha(readFileSync(join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml'))) }
const planDigest = sha(JSON.stringify(plan))
const dir = join(root, '.runtime/efficiency', round.id)
mkdirSync(dir, { recursive: true })
const planPath = join(dir, 'plan.json')
if (existsSync(planPath) && JSON.parse(readFileSync(planPath, 'utf8')).planDigest !== planDigest) throw Error('round: plan changed after freezing; use a new id')
if (!existsSync(planPath)) writeFileSync(planPath, JSON.stringify({ ...plan, planDigest, frozenAt: new Date().toISOString() }, null, 2))
const receiptsPath = join(dir, 'receipts.jsonl')
const prior = existsSync(receiptsPath) ? readFileSync(receiptsPath, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []
const done = new Map<string, any>()
for (const r of prior) if (r.planDigest === planDigest && r.status !== 'infra' && r.cost?.complete && r.policyAudit?.state === 'complete') done.set(`${r.task}|${r.arm}|${r.attempt}`, r)
const record = (row: Record<string, unknown>) => { appendFileSync(receiptsPath, JSON.stringify({ planDigest, at: new Date().toISOString(), ...row }) + '\n'); console.log(JSON.stringify(row)) }

const envFile = REHEARSAL ? '' : readFileSync(join(root, '.env.local'), 'utf8')
const keys = REHEARSAL ? ['rehearsal-local'] : ['OPENROUTER_API_KEY', 'OPENROUTER_API_KEY_2', 'OPENROUTER_API_KEY_3']
  .map(n => new RegExp('^' + n + '=(.+)$', 'm').exec(envFile)?.[1]?.trim()).filter((k): k is string => !!k)
let keyIndex = 0
const route = join(dir, 'route.yml')
writeFileSync(route, ['- id: llm-pi-ai', '  config:', '    providers:', '      openrouter:', '        api: openai-completions',
  '        baseURL: ' + JSON.stringify(REHEARSAL ?? 'https://openrouter.ai/api/v1'), '        apiKeyEnv: OPENROUTER_API_KEY', '        retryPolicy:', '          mode: normal',
  '          maxRetries: 0', '        models:', '          - id: ' + JSON.stringify(MODEL), '            contextWindow: 1048576',
  '- id: session-telemetry-otel', '  disabled: true', '- id: otel', '  disabled: true', ''].join('\n'))
const evaluators = new Map<number, DshSdkTaskEvaluator>()
const evaluatorFor = (k: number) => {
  if (!evaluators.has(k)) {
    const env: Record<string, string> = { DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', OPENROUTER_API_KEY: keys[k],
      TSX_TSCONFIG_PATH: join(root, 'apps/cli/tsconfig.json') }
    for (const n of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']) if (process.env[n]) env[n] = process.env[n]!
    evaluators.set(k, new DshSdkTaskEvaluator({
      launch: { nodePath: process.execPath, nodeArgs: ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/esm/index.mjs')).href],
        dshBin: join(root, 'apps/cli/src/bin.ts'), env,
        patches: [join(root, 'apps/cli/src/sdk-source.cordis.patch.yml'), route, join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml')] },
      workRoot: join(dir, 'work'), timeouts: { initializeMs: 240_000, requestMs: 300_000 }, turnTimeoutMs: TASK_DEADLINE_MS,
      isolatedAudit: { auditModule: join(root, 'packages/alaira/audit/src/index.ts'), policyModule: join(root, 'packages/alaira/tool-policy/src/index.ts'),
        lockedBridge: bridgeFile, sdkServer: join(root, 'packages/sdk/server/src/index.ts'), revision: 'rsi-auditado-v2', maxRecords: 10_000,
        classes: { read: 'read-only', glob: 'read-only', grep: 'read-only' } },
    }))
  }
  return evaluators.get(k)!
}
const driver = { metadata: { apiVersion: 1, id: 'openrouter', kind: 'openrouter', tools: 'native', implementation: { name: 'dsh-sdk', version: '1' } } }
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** One attempt. Returns 'ok' | 'infra' | 'quota' (all keys exhausted). */
async function attempt(taskId: string, arm: 'base' | 'candidate', n: number): Promise<{ state: 'ok' | 'infra' | 'quota', row?: any }> {
  const key = `${taskId}|${arm}|${n}`
  if (done.has(key)) return { state: 'ok', row: done.get(key) }
  while (keyIndex < keys.length) {
    const started = performance.now(), signal = AbortSignal.timeout(TASK_DEADLINE_MS)
    try {
      const answer = await evaluatorFor(keyIndex).evaluate(byId.get(taskId), driver, { provider: 'openrouter', model: MODEL, maxTokens: MAX_OUTPUT },
        { signal, alive: () => !signal.aborted }, { canonicalProfilePatch: patches[arm] })
      const row = { task: taskId, arm, attempt: n, key: keyIndex, status: answer.verification.status, usage: answer.usage, cost: answer.cost,
        policyAudit: answer.policyAudit, wallMs: Math.round(performance.now() - started) }
      record(row)
      if (row.cost?.complete && row.policyAudit?.state === 'complete') { done.set(key, row); return { state: 'ok', row } }
      return { state: 'infra', row }
    } catch (error) {
      const cause = isCostBearingError(error) && error.cause instanceof Error ? error.cause.message : (error as Error)?.message ?? ''
      const rate = /\b429\b|rate.?limit|free-models-per-day|quota/i.test(cause)
      record({ task: taskId, arm, attempt: n, key: keyIndex, status: 'infra', category: rate ? 'rate-limit' : signal.aborted ? 'timeout' : 'unclassified',
        cost: isCostBearingError(error) ? error.cost : null, wallMs: Math.round(performance.now() - started) })
      if (!rate) return { state: 'infra' }
      keyIndex++  // rotate; a rate-limited attempt is retried with the next key
      await sleep(GAP_MS)
    }
  }
  return { state: 'quota' }
}

let stop: string | undefined
outer: for (const [index, taskId] of ids.entries()) {
  for (const arm of (index % 2 === 0 ? ['base', 'candidate'] : ['candidate', 'base']) as ('base' | 'candidate')[]) {
    const first = await attempt(taskId, arm, 1)
    if (first.state === 'quota') { stop = 'quota-exhausted'; break outer }
    await sleep(GAP_MS)
    // Control: base with more attempts under the same per-task budget, only after a verified failure.
    if (arm === 'base' && first.state === 'ok' && first.row.status !== 'pass' && first.row.cost.total < TASK_TOKEN_BUDGET / 2) {
      const second = await attempt(taskId, 'base', 2)
      if (second.state === 'quota') { stop = 'quota-exhausted'; break outer }
      await sleep(GAP_MS)
    }
  }
}
record({ terminal: stop ?? 'complete', completePairs: ids.filter(id => done.has(`${id}|base|1`) && done.has(`${id}|candidate|1`)).length, of: ids.length })
