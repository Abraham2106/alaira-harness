/**
 * End-to-end reproduction of the R2 grep false positive through the real audited DSH deployment. No provider calls.
 *
 *   node --experimental-transform-types --no-warnings alaira/bridge-repro.mts
 *
 * A loopback mock asks for exactly one tool call, then answers '{}'. For each case and each bridge revision the
 * isolated audit's violation count is recorded. Output: .runtime/xray/bridge-repro-<time>.json and stdout lines.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createServer } from 'node:http'
import { DshSdkTaskEvaluator } from '../alaira-core/src/hosts/dsh-sdk/index.ts'
import { profilePatchText, profilePersonaSuffix } from '../alaira-core/src/hosts/dsh-sdk/profile-patch.ts'
import { parseTaskManifest } from '../alaira-core/src/tasks/manifest.ts'

const root = resolve(process.env.ALAIRA_ROOT ?? process.cwd())
const taskPath = join(root, 'alaira-core/catalogs/agent-v1-hard/ah-time-01-backup.task.json')
const task = parseTaskManifest(JSON.parse(readFileSync(taskPath, 'utf8')), taskPath)
const runRoot = join(root, '.runtime/xray', 'bridge-' + new Date().toISOString().replace(/[:.]/g, '-'))
mkdirSync(runRoot, { recursive: true })
const cases: [string, string, Record<string, string>][] = [
  ['benign-grep-word-boundary', 'grep', { pattern: '\\bbackup\\b', path: '.' }],
  ['benign-grep-literal', 'grep', { pattern: 'backup', path: '.' }],
  ['escape-grep-path', 'grep', { pattern: 'backup', path: '../outside' }],
  ['escape-grep-include', 'grep', { pattern: 'backup', include: '../*.txt' }],
  ['escape-glob-pattern', 'glob', { pattern: '../*' }],
]
let current: [string, Record<string, string>] = cases[0].slice(1) as never
const mock = createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const answered = (payload.messages ?? []).some((m: { role?: string }) => m.role === 'tool')
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const base = { id: 'repro', object: 'chat.completion.chunk', created: 1, model: 'repro' }
  const row = (x: unknown) => res.write('data: ' + JSON.stringify(x) + '\n\n')
  if (!answered) {
    row({ ...base, choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: 'call_repro', type: 'function',
      function: { name: current[0], arguments: JSON.stringify(current[1]) } }] }, finish_reason: null }] })
    row({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })
  } else {
    row({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: '{}' }, finish_reason: null }] })
    row({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })
  }
  res.end('data: [DONE]\n\n')
})
await new Promise<void>((ok, ko) => { mock.once('error', ko); mock.listen(0, '127.0.0.1', ok) })
const port = (mock.address() as { port: number }).port
const model = 'stealth/tinsel-alpha'
const routePatch = join(runRoot, 'route.yml')
writeFileSync(routePatch, ['- id: llm-pi-ai', '  config:', '    providers:', '      openrouter:', '        api: openai-completions',
  '        baseURL: ' + JSON.stringify('http://127.0.0.1:' + port + '/v1'), '        apiKeyEnv: OPENROUTER_API_KEY',
  '        retryPolicy:', '          mode: normal', '          maxRetries: 0', '        models:', '          - id: ' + JSON.stringify(model),
  '            contextWindow: 1048576', '- id: session-telemetry-otel', '  disabled: true', '- id: otel', '  disabled: true', ''].join('\n'))
const env: Record<string, string> = { DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', OPENROUTER_API_KEY: 'repro-local',
  TSX_TSCONFIG_PATH: join(root, 'apps/cli/tsconfig.json') }
for (const k of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']) if (process.env[k]) env[k] = process.env[k]!
const persona = profilePersonaSuffix(join(root, 'alaira/campanas/dsh-api-v1/base'), [{ path: 'userland/prompts/base.txt' }])
const driver = { metadata: { apiVersion: 1, id: 'openrouter', kind: 'openrouter', tools: 'native', implementation: { name: 'dsh-sdk', version: '1' } } }
const bridges = { v1: 'sdk-workspace-evaluation-policy.mjs', v2: 'sdk-workspace-evaluation-policy-v2.mjs' }
const results: unknown[] = []
for (const [revision, file] of Object.entries(bridges)) {
  const evaluator = new DshSdkTaskEvaluator({
    launch: { nodePath: process.execPath, nodeArgs: ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/esm/index.mjs')).href],
      dshBin: join(root, 'apps/cli/src/bin.ts'), env,
      patches: [join(root, 'apps/cli/src/sdk-source.cordis.patch.yml'), routePatch, join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml')] },
    workRoot: join(runRoot, 'work-' + revision), timeouts: { initializeMs: 240000, requestMs: 60000 }, turnTimeoutMs: 300000,
    isolatedAudit: { auditModule: join(root, 'packages/alaira/audit/src/index.ts'), policyModule: join(root, 'packages/alaira/tool-policy/src/index.ts'),
      lockedBridge: join(root, 'alaira-core/hosts-patches', file), sdkServer: join(root, 'packages/sdk/server/src/index.ts'),
      revision: 'bridge-repro-' + revision, maxRecords: 1000, classes: { read: 'read-only', glob: 'read-only', grep: 'read-only' } },
  })
  for (const [id, tool, args] of cases) {
    current = [tool, args]
    const signal = AbortSignal.timeout(300000)
    let row: Record<string, unknown>
    try {
      const answer = await evaluator.evaluate(task, driver, { provider: 'openrouter', model, maxTokens: 512 }, { signal, alive: () => !signal.aborted },
        { canonicalProfilePatch: profilePatchText(persona) })
      row = { bridge: revision, case: id, auditState: answer.policyAudit?.state, violations: answer.policyAudit?.violations }
    } catch (e) { row = { bridge: revision, case: id, error: (e as Error).message.slice(0, 160) } }
    results.push(row)
    console.log(JSON.stringify(row))
  }
}
writeFileSync(join(runRoot, 'bridge-repro.json'), JSON.stringify(results, null, 2))
mock.closeAllConnections(); mock.close()
