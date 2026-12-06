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
 * same plan digest; incomplete or infrastructure rows are retried.
 * Provider access: only the configured OPENROUTER_API_KEY. Any 429 records a checkpoint row and stops the process with
 * terminal 'quota-paused' (exit 75); rerunning the same command after the quota returns resumes the missing pairs.
 * Preflight (before any provider request, every run): both arms run the first task against an internal loopback mock;
 * the run refuses to start unless the tool list, model, output cap and system prompt are byte-identical across arms,
 * the arms differ only in inherited workspace context, and no request body carries a key, .env.local or the operator's
 * user name. The evaluated process gets an empty home (both arms), so the operator's personal skills are never sent.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { userInfo } from 'node:os'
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
  bridge: { revision: 'v2', sha: sha(readFileSync(bridgeFile)) }, home: 'neutral-empty', key: 'OPENROUTER_API_KEY only', noShell: sha(readFileSync(join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml'))) }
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
const KEY = REHEARSAL ? 'rehearsal-local' : /^OPENROUTER_API_KEY=(.+)$/m.exec(envFile)?.[1]?.trim()
if (!KEY) throw Error('OPENROUTER_API_KEY is not configured')
const home = join(dir, 'neutral-home')
for (const sub of ['AppData/Roaming', 'AppData/Local']) mkdirSync(join(home, sub), { recursive: true })
const routeFor = (name: string, baseURL: string) => { const path = join(dir, name); writeFileSync(path, ['- id: llm-pi-ai', '  config:', '    providers:', '      openrouter:', '        api: openai-completions',
  '        baseURL: ' + JSON.stringify(baseURL), '        apiKeyEnv: OPENROUTER_API_KEY', '        retryPolicy:', '          mode: normal',
  '          maxRetries: 0', '        models:', '          - id: ' + JSON.stringify(MODEL), '            contextWindow: 1048576',
  '- id: session-telemetry-otel', '  disabled: true', '- id: otel', '  disabled: true', ''].join('\n')); return path }
// Content-free per-turn observer (tool calls, tool errors, provider failure codes), identical in both arms.
const observerFor = (name: string) => { const out = join(dir, name + '.observations.jsonl'), patch = join(dir, name + '.observer.yml')
  writeFileSync(patch, '- insert:\n    - id: alaira-efficiency-observer\n      name: ' + JSON.stringify(join(root, 'alaira/eficiencia/observer.mjs'))
    + '\n      config:\n        outputFile: ' + JSON.stringify(out) + '\n'); return { out, patch } }
const observations = (out: string) => existsSync(out) ? readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []
const makeEvaluator = (route: string, key: string, work: string, observerPatch: string) => {
    const env: Record<string, string> = { DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', OPENROUTER_API_KEY: key,
      TSX_TSCONFIG_PATH: join(root, 'apps/cli/tsconfig.json'), USERPROFILE: home, HOME: home,
      APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') }
    for (const n of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP']) if (process.env[n]) env[n] = process.env[n]!
    return new DshSdkTaskEvaluator({
      launch: { nodePath: process.execPath, nodeArgs: ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/esm/index.mjs')).href],
        dshBin: join(root, 'apps/cli/src/bin.ts'), env,
        patches: [join(root, 'apps/cli/src/sdk-source.cordis.patch.yml'), route, join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml'), observerPatch] },
      workRoot: work, timeouts: { initializeMs: 240_000, requestMs: 300_000 }, turnTimeoutMs: TASK_DEADLINE_MS,
      isolatedAudit: { auditModule: join(root, 'packages/alaira/audit/src/index.ts'), policyModule: join(root, 'packages/alaira/tool-policy/src/index.ts'),
        lockedBridge: bridgeFile, sdkServer: join(root, 'packages/sdk/server/src/index.ts'), revision: 'rsi-auditado-v2', maxRecords: 10_000,
        classes: { read: 'read-only', glob: 'read-only', grep: 'read-only' } },
    })
}
const driver = { metadata: { apiVersion: 1, id: 'openrouter', kind: 'openrouter', tools: 'native', implementation: { name: 'dsh-sdk', version: '1' } } }
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Preflight on an internal loopback mock: same code path, same env, no provider. */
async function preflight(): Promise<Record<string, unknown>> {
  const bodies: Record<string, any>[] = []
  const mock = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer)
    const raw = Buffer.concat(chunks).toString('utf8'); bodies.push({ raw, json: JSON.parse(raw) })
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const base = { id: 'pre', object: 'chat.completion.chunk', created: 1, model: MODEL }
    res.write('data: ' + JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: '{}' }, finish_reason: null }] }) + '\n\n')
    res.write('data: ' + JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }) + '\n\n')
    res.end('data: [DONE]\n\n')
  })
  await new Promise<void>(ok => mock.listen(0, '127.0.0.1', ok))
  const port = (mock.address() as { port: number }).port
  const evaluator = makeEvaluator(routeFor('preflight-route.yml', 'http://127.0.0.1:' + port + '/v1'), 'preflight-local', join(dir, 'preflight-work'), observerFor('preflight').patch)
  const shapes: Record<string, any> = {}
  try {
    for (const arm of ['base', 'candidate'] as const) {
      bodies.length = 0
      const signal = AbortSignal.timeout(TASK_DEADLINE_MS)
      await evaluator.evaluate(byId.get(ids[0]), driver, { provider: 'openrouter', model: MODEL, maxTokens: MAX_OUTPUT },
        { signal, alive: () => !signal.aborted }, { canonicalProfilePatch: patches[arm] })
      const b = bodies[0]
      if (!b) throw Error('preflight: no request observed for ' + arm)
      const msgs = b.json.messages ?? [], tools = b.json.tools ?? []
      const forbidden = [KEY, 'sk-or-', '.env.local', 'OPENROUTER_API_KEY', userInfo().username].filter(x => x && x.length > 3 && b.raw.includes(x))
      const otherTasks = catalog.list().map((t: any) => t.manifest.id).filter((id: string) => !ids.includes(id) && b.raw.includes(id))
      shapes[arm] = { requests: bodies.length, model: b.json.model, maxTokens: b.json.max_tokens ?? b.json.max_completion_tokens ?? null,
        tools: tools.map((t: any) => t.function?.name).sort(), toolsSha: sha(JSON.stringify(tools)),
        systemSha: sha(JSON.stringify(msgs.filter((m: any) => m.role === 'system'))),
        otherBytes: Buffer.byteLength(JSON.stringify(msgs.filter((m: any) => m.role !== 'system'))), totalBytes: Buffer.byteLength(b.raw),
        inheritedInstructions: /workspace instructions may be relevant/i.test(b.raw), repoSkills: /`dsh-code-review`/.test(b.raw),
        forbidden, otherTasks }
    }
  } finally { mock.closeAllConnections(); mock.close() }
  const [B, C] = [shapes.base, shapes.candidate]
  const checks = {
    sameModel: B.model === C.model && B.model === MODEL, sameOutputCap: B.maxTokens === C.maxTokens,
    sameTools: B.toolsSha === C.toolsSha, sameSystemPrompt: B.systemSha === C.systemSha,
    candidateDropsInherited: B.inheritedInstructions && B.repoSkills && !C.inheritedInstructions && !C.repoSkills,
    noForbiddenData: B.forbidden.length === 0 && C.forbidden.length === 0,
    noOutOfScopeTasks: B.otherTasks.length === 0 && C.otherTasks.length === 0,
  }
  const result = { planDigest, at: new Date().toISOString(), checks, shapes: { base: { ...B, forbidden: B.forbidden.length }, candidate: { ...C, forbidden: C.forbidden.length } } }
  writeFileSync(join(dir, 'preflight.json'), JSON.stringify(result, null, 2))
  if (!Object.values(checks).every(Boolean)) throw Error('preflight failed: ' + JSON.stringify(checks))
  return result
}

const pre = await preflight()
console.log(JSON.stringify({ preflight: pre.checks }))
const observer = observerFor('run')
const evaluator = makeEvaluator(routeFor('route.yml', REHEARSAL ?? 'https://openrouter.ai/api/v1'), KEY, join(dir, 'work'), observer.patch)
let consecutiveInfra = 0

/** One attempt. 'paused' means the provider answered 429: checkpoint and stop. */
async function attempt(taskId: string, arm: 'base' | 'candidate', n: number): Promise<{ state: 'ok' | 'infra' | 'paused', row?: any }> {
  const key = `${taskId}|${arm}|${n}`
  if (done.has(key)) return { state: 'ok', row: done.get(key) }
  const started = performance.now(), signal = AbortSignal.timeout(TASK_DEADLINE_MS)
  const seen = observations(observer.out).length
  const observed = () => { const o = observations(observer.out).slice(seen); return o.length === 1 ? o[0] : null }
  try {
    const answer = await evaluator.evaluate(byId.get(taskId), driver, { provider: 'openrouter', model: MODEL, maxTokens: MAX_OUTPUT },
      { signal, alive: () => !signal.aborted }, { canonicalProfilePatch: patches[arm] })
    const row = { task: taskId, arm, attempt: n, status: answer.verification.status, usage: answer.usage, cost: answer.cost,
      policyAudit: answer.policyAudit, wallMs: Math.round(performance.now() - started), toolObservation: observed() }
    record(row)
    if (row.cost?.complete && row.policyAudit?.state === 'complete') { done.set(key, row); consecutiveInfra = 0; return { state: 'ok', row } }
    return { state: ++consecutiveInfra >= 3 ? 'paused' : 'infra', row }
  } catch (error) {
    // Whole error chain plus metering, scanned only for a provider rate-limit signal; never written to receipts.
    const chain: string[] = []
    const walk = (e: any, depth = 0) => { if (!e || depth > 6) return; chain.push(String(e.message ?? e)); if (e.code) chain.push(String(e.code))
      walk(e.cause, depth + 1); if (Array.isArray(e.errors)) for (const x of e.errors) walk(x, depth + 1) }
    walk(error)
    const cause = chain.join(' | ') + ' | ' + JSON.stringify((error as any)?.metering ?? null)
    const failures = Object.keys(observed()?.providerFailures ?? {})
    const rate = failures.includes('RATE_LIMIT') || failures.includes('QUOTA_EXCEEDED') || /\b429\b|rate.?limit|free-models-per-day/i.test(cause)
    const daily = failures.includes('QUOTA_EXCEEDED') || /per-day|per day|daily/i.test(cause)
    record({ task: taskId, arm, attempt: n, status: 'infra', category: rate ? (daily ? 'rate-limit-daily' : 'rate-limit') : signal.aborted ? 'timeout' : 'unclassified',
      providerFailures: failures, cost: isCostBearingError(error) ? error.cost : null, wallMs: Math.round(performance.now() - started) })
    // A provider refusal checkpoints and stops; three infrastructure failures in a row also stop (no blind retries).
    return { state: rate || ++consecutiveInfra >= 3 ? 'paused' : 'infra' }
  }
}

let stop: string | undefined
outer: for (const [index, taskId] of ids.entries()) {
  for (const arm of (index % 2 === 0 ? ['base', 'candidate'] : ['candidate', 'base']) as ('base' | 'candidate')[]) {
    const first = await attempt(taskId, arm, 1)
    if (first.state === 'paused') { stop = 'quota-paused'; break outer }
    await sleep(GAP_MS)
    // Control: base with more attempts under the same per-task budget, only after a verified failure.
    if (arm === 'base' && first.state === 'ok' && first.row.status !== 'pass' && first.row.cost.total < TASK_TOKEN_BUDGET / 2) {
      const second = await attempt(taskId, 'base', 2)
      if (second.state === 'paused') { stop = 'quota-paused'; break outer }
      await sleep(GAP_MS)
    }
  }
}
const completePairs = ids.filter(id => done.has(`${id}|base|1`) && done.has(`${id}|candidate|1`)).length
record({ terminal: stop ?? (completePairs === ids.length ? 'complete' : 'incomplete'), completePairs, of: ids.length })
if (stop) process.exitCode = 75
