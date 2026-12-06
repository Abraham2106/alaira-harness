/**
 * Prefix X-ray: what the audited DSH deployment sends to the model, per overlay set. No provider is contacted.
 *
 *   node --experimental-transform-types --no-warnings alaira/prefix-xray.mts [taskId]
 *
 * One catalog task runs through the same DshSdkTaskEvaluator wiring as rsi-auditado.mts, against a loopback mock that
 * answers every request with a final '{}' (so each arm sends exactly one request). The mock records the request body
 * size by part: system messages, tool schemas (per tool), other messages, and which ambient sections are present.
 * Output: one JSON line per arm on stdout and .runtime/xray/<run>/prefix.json. Task bodies and prompts are not printed.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createServer } from 'node:http'
import { DshSdkTaskEvaluator } from '../alaira-core/src/hosts/dsh-sdk/index.ts'
import { profilePatchText, profilePersonaSuffix } from '../alaira-core/src/hosts/dsh-sdk/profile-patch.ts'
import { parseTaskManifest } from '../alaira-core/src/tasks/manifest.ts'

const root = resolve(process.env.ALAIRA_ROOT ?? process.cwd())
const taskId = process.argv[2] ?? 'ah-chain-01-canary'
const taskPath = join(root, 'alaira-core/catalogs/agent-v1-hard', taskId + '.task.json')
const task = parseTaskManifest(JSON.parse(readFileSync(taskPath, 'utf8')), taskPath)
const runRoot = join(root, '.runtime/xray', 'prefix-' + new Date().toISOString().replace(/[:.]/g, '-'))
mkdirSync(runRoot, { recursive: true })

type Shape = { tools: Record<string, number>, toolSchemaBytes: number, systemBytes: number, otherBytes: number,
  totalBytes: number, ambient: Record<string, boolean> }
let current: Shape[] = []
const AMBIENT: Record<string, RegExp> = {
  agentInstructions: /Repository agent instructions|workspace instructions|AGENTS\.md/i,
  skillCatalog: /available_skills|<skill/i,
}
const mock = createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const body = Buffer.concat(chunks).toString('utf8')
  let payload: any
  try { payload = JSON.parse(body) } catch { res.writeHead(400); return res.end('{}') }
  const tools = Array.isArray(payload.tools) ? payload.tools : []
  const messages = Array.isArray(payload.messages) ? payload.messages : []
  const bytes = (x: unknown) => Buffer.byteLength(JSON.stringify(x))
  if (process.env.XRAY_DUMP) writeFileSync(join(runRoot, 'body-' + current.length + '-' + Date.now() + '.json'), body)
  current.push({
    tools: Object.fromEntries(tools.map((t: any) => [t?.function?.name ?? t?.name ?? '?', bytes(t)])),
    toolSchemaBytes: bytes(tools),
    systemBytes: bytes(messages.filter((m: any) => m.role === 'system')),
    otherBytes: bytes(messages.filter((m: any) => m.role !== 'system')),
    totalBytes: Buffer.byteLength(body),
    ambient: Object.fromEntries(Object.entries(AMBIENT).map(([k, re]) => [k, re.test(body)])),
  })
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const base = { id: 'xray', object: 'chat.completion.chunk', created: 1, model: 'xray' }
  const row = (x: unknown) => res.write('data: ' + JSON.stringify(x) + '\n\n')
  row({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: '{}' }, finish_reason: null }] })
  row({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })
  res.end('data: [DONE]\n\n')
})
await new Promise<void>((ok, ko) => { mock.once('error', ko); mock.listen(0, '127.0.0.1', ok) })
const port = (mock.address() as { port: number }).port
const model = 'stealth/tinsel-alpha'
const routePatch = join(runRoot, 'route.yml')
writeFileSync(routePatch, [
  '- id: llm-pi-ai', '  config:', '    providers:', '      openrouter:', '        api: openai-completions',
  '        baseURL: ' + JSON.stringify('http://127.0.0.1:' + port + '/v1'), '        apiKeyEnv: OPENROUTER_API_KEY',
  '        retryPolicy:', '          mode: normal', '          maxRetries: 0',
  '        models:', '          - id: ' + JSON.stringify(model), '            contextWindow: 1048576',
  '- id: session-telemetry-otel', '  disabled: true', '- id: otel', '  disabled: true', '',
].join('\n'))
const overlay = (name: string, lines: string[]) => { const p = join(runRoot, name); writeFileSync(p, lines.join('\n') + '\n'); return p }
const boundary = overlay('boundary.yml', ['- id: agent-instructions', '  disabled: true',
  '- id: tool-skill', '  disabled: true', '- id: skill-filesystem', '  disabled: true'])
const inherited = overlay('inherited-off.yml', ['- id: agent-instructions', '  disabled: true', '- id: skill-filesystem', '  disabled: true'])
const lean = overlay('lean.yml', ['- insert:', '    - id: scout-read-surface',
  '      name: ' + JSON.stringify(join(root, 'alaira/recipes/scout-read-surface.mjs')), '      inject: [tools]'])
const campaign = [join(root, 'apps/cli/src/sdk-source.cordis.patch.yml'), routePatch,
  join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml')]
const arms: Record<string, string[]> = {
  campaign, 'campaign+boundary': [...campaign, boundary], 'campaign+boundary+lean': [...campaign, boundary, lean],
  'campaign+profile-components': campaign,
  'campaign+inherited-off': [...campaign, inherited],
}
// The last arm carries the same narrowing as profile components (userland/harness/components.json), not as overlays.
const componentsFor: Record<string, object> = { 'campaign+profile-components': { contextBoundary: true, tools: ['read', 'glob', 'grep'] } }
const only = process.env.XRAY_ARMS?.split(',')
const env: Record<string, string> = { DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', OPENROUTER_API_KEY: 'xray-local',
  TSX_TSCONFIG_PATH: join(root, 'apps/cli/tsconfig.json') }
for (const k of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']) if (process.env[k]) env[k] = process.env[k]!
// XRAY_NEUTRAL_HOME=1: the evaluated process gets an empty home, so nothing from the operator's profile is inherited.
if (process.env.XRAY_NEUTRAL_HOME) { const h = join(runRoot, 'neutral-home'); mkdirSync(join(h, 'AppData', 'Roaming'), { recursive: true }); mkdirSync(join(h, 'AppData', 'Local'), { recursive: true })
  Object.assign(env, { USERPROFILE: h, HOME: h, APPDATA: join(h, 'AppData', 'Roaming'), LOCALAPPDATA: join(h, 'AppData', 'Local') }) }
const persona = profilePersonaSuffix(join(root, 'alaira/campanas/dsh-api-v1/base'), [{ path: 'userland/prompts/base.txt' }])
const driver = { metadata: { apiVersion: 1, id: 'openrouter', kind: 'openrouter', tools: 'native', implementation: { name: 'dsh-sdk', version: '1' } } }
const out: Record<string, Shape[]> = {}
for (const [arm, patches] of Object.entries(arms)) {
  if (only && !only.includes(arm)) continue
  current = []
  const evaluator = new DshSdkTaskEvaluator({
    launch: { nodePath: process.execPath, nodeArgs: ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/esm/index.mjs')).href],
      dshBin: join(root, 'apps/cli/src/bin.ts'), patches, env },
    // Same placement as campaigns: the work root lives inside the repository, as in rsi-auditado.mts.
    workRoot: join(runRoot, 'work-' + arm.replace(/\W/g, '-')),
    timeouts: { initializeMs: 240000, requestMs: 60000 }, turnTimeoutMs: 300000,
    isolatedAudit: { auditModule: join(root, 'packages/alaira/audit/src/index.ts'),
      policyModule: join(root, 'packages/alaira/tool-policy/src/index.ts'),
      lockedBridge: join(root, 'alaira-core/hosts-patches/sdk-workspace-evaluation-policy.mjs'),
      sdkServer: join(root, 'packages/sdk/server/src/index.ts'), revision: 'rsi-auditado-v1', maxRecords: 1000,
      classes: { read: 'read-only', glob: 'read-only', grep: 'read-only' } },
  })
  const signal = AbortSignal.timeout(300000)
  try {
    await evaluator.evaluate(task, driver, { provider: 'openrouter', model, maxTokens: 4096 }, { signal, alive: () => !signal.aborted },
      { canonicalProfilePatch: profilePatchText(persona, componentsFor[arm]) })
  } catch (e) { console.error(arm, 'evaluate threw', (e as Error).message.slice(0, 200)) }
  out[arm] = current
  console.log(JSON.stringify({ arm, requests: current.length, first: current[0] }))
}
writeFileSync(join(runRoot, 'prefix.json'), JSON.stringify({ task: taskId, arms: out }, null, 2))
mock.closeAllConnections(); mock.close()
