/** Isolated Windows smoke through the shipped web profile, using existing weights and runtime only. */
import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { once } from 'node:events'
import { createWriteStream } from 'node:fs'
import { cp, mkdir, mkdtemp, open, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs, promisify } from 'node:util'

const { values } = parseArgs({ options: Object.fromEntries(
  ['registry', 'runtime', 'gpu', 'lock', 'report', 'home-root'].map(name => [name, { type: 'string' }]),
) })
for (const name of ['registry', 'runtime', 'gpu', 'lock', 'report', 'home-root']) assert(values[name], `--${name} is required`)
assert.equal(process.platform, 'win32', 'This native smoke currently targets Windows')
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const execute = promisify(execFile)
const home = await mkdtemp(join(resolve(values['home-root']), 'wbs-g0-'))
const cwd = join(home, 'workspace')
const data = join(home, 'alaira')
await mkdir(cwd)
await mkdir(data)
const registry = JSON.parse(await readFile(resolve(values.registry), 'utf8'))
const model = registry.library.find(row => /Nemotron/i.test(row.name))
assert(model, 'An existing Nemotron GGUF is required; this smoke never downloads weights')
assert.equal((await stat(model.path)).size, model.size)
await cp(resolve(values.runtime), join(data, 'engines', 'llama.cpp'), { recursive: true, errorOnExist: true })
await writeFile(join(data, 'library.v2.json'), JSON.stringify({
  version: 2, modelsRoot: join(home, 'models'), library: [{ ...model, external: true }], downloads: [],
}), { mode: 0o600 })
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|^DSH_/i.test(name)))
Object.assign(env, {
  DSH_HOME: home, LOCALAPPDATA: join(home, 'localappdata'), DSH_WORKSPACE_ROOT: cwd,
  DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED',
})
const portProbe = createServer()
await new Promise((accept, reject) => { portProbe.once('error', reject); portProbe.listen(0, '127.0.0.1', accept) })
const port = portProbe.address().port
await new Promise((accept, reject) => portProbe.close(error => error ? reject(error) : accept()))
const origin = `http://127.0.0.1:${port}`
const patch = join(home, 'smoke.patch.yml')
const quote = JSON.stringify
await writeFile(patch, `
- id: sandbox-policy
  config:
    mode: workspace-write
    workspaceRoot: ${quote(cwd)}
- id: approval
  config:
    policy: ask
- id: workspace-controller
  config:
    documentsDirectory: ${quote(cwd)}
- id: session-log-deepseek
  config:
    enabled: false
${['session-telemetry-otel', 'otel', 'plugin-package-inventory-deepseek', 'desktop-product-telemetry', 'product-analytics'].map(id => `- id: ${id}\n  disabled: true`).join('\n')}
- id: alaira-local-models
  config:
    dataDirectory: ${quote(data)}
    modelsRoot: ${quote(join(home, 'models'))}
    ollamaBaseURL: http://127.0.0.1:11434
    qvacContextWindow: 16384
    qvacDevice: cpu
    qvacProbeTimeoutMs: 60000
    ollamaContextWindow: 16384
    llamaDevice: ${quote(values.gpu)}
    llamaContextWindow: 65536
    llamaMaxTokens: 8192
    llamaPreloadOnChatOpen: false
- id: agent-default-model
  config:
    provider: alaira-llamacpp
    model: ${quote(model.id)}
- insert:
    - id: smoke-observer
      name: ${quote(pathToFileURL(join(home, 'observer.mjs')).href)}
`)
await writeFile(join(home, 'observer.mjs'), `
import { writeFileSync } from 'node:fs'
export const name = 'smoke-observer'
export const inject = ['connection', 'webServer']
export function apply(ctx) {
  writeFileSync(${quote(join(home, 'login.txt'))}, ctx.connection.authenticatedUrl(${quote(origin + '/')}), {mode:0o600})
  ctx.effect(() => {
    const stop = message => { if (message?.type === 'smoke-stop') process.emit('SIGTERM') }
    process.on('message', stop)
    return () => process.off('message', stop)
  })
}
`)
const cli = join(repo, 'apps', 'cli', 'lib', 'bin.js')
const args = [cli, '--profile', 'web', '--patch', patch]
const report = { startedAt: new Date().toISOString(), gpu: values.gpu, checks: {}, result: 'failed' }
let child, lock, sessionId, api
const pause = ms => new Promise(accept => setTimeout(accept, ms))
async function eventually(action, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let last
  do { try { return await action() } catch (error) { last = error }; await pause(500) } while (Date.now() < deadline)
  throw last
}
async function gpuMemory() {
  const { stdout } = await execute('nvidia-smi', ['--query-gpu=name,memory.used,memory.total', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 10000 })
  const row = stdout.trim().split(/\r?\n/).map(line => line.split(',').map(value => value.trim())).find(row => row[0] === values.gpu)
  assert(row, 'The pinned NVIDIA device was not reported')
  return { name: row[0], usedMiB: Number(row[1]), totalMiB: Number(row[2]) }
}
try {
  report.step = 'dump-config'
  const { stdout } = await execute(process.execPath, [...args, '--dump-config'], { cwd, env, windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 ** 2 })
  await writeFile(join(home, 'effective.yml'), stdout, { mode: 0o600 })
  const yaml = createRequire(join(repo, 'packages', 'boot', 'app-boot', 'package.json'))('js-yaml')
  const schema = yaml.DEFAULT_SCHEMA.extend([new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: value => value })])
  const entries = yaml.load(stdout, { schema })
  const find = id => entries.find(row => row.id === id)
  assert.equal(find('session-log-deepseek')?.config.enabled, false)
  for (const id of ['session-telemetry-otel', 'otel', 'desktop-product-telemetry', 'product-analytics']) assert.equal(find(id)?.disabled, true)
  assert.equal(find('alaira-local-models')?.config.llamaDevice, values.gpu)
  report.checks.telemetryDisabled = true
  report.beforeGpu = await gpuMemory()
  lock = await open(resolve(values.lock), 'wx', 0o600)
  await lock.writeFile(JSON.stringify({ pid: process.pid, purpose: 'Alaira G0 native smoke', startedAt: report.startedAt }))
  report.step = 'boot'
  const output = createWriteStream(join(home, 'stdout.log'), { mode: 0o600 })
  const errors = createWriteStream(join(home, 'stderr.log'), { mode: 0o600 })
  await Promise.all([once(output, 'open'), once(errors, 'open')])
  child = spawn(process.execPath, [...args, '--host', '127.0.0.1', '--port', String(port), '--no-open'], { cwd, env, windowsHide: true, stdio: ['ignore', output, errors, 'ipc'] })
  const cookie = await eventually(async () => {
    assert.equal(child.exitCode, null, 'Smoke host exited during startup')
    const login = await readFile(join(home, 'login.txt'), 'utf8')
    assert.equal(new URL(login).origin, origin)
    const response = await fetch(login, { redirect: 'manual', signal: AbortSignal.timeout(3000) })
    const value = response.headers.getSetCookie().map(row => row.split(';')[0]).join('; ')
    assert(value, 'No authenticated owner cookie')
    return value
  }, 60000)
  const headers = { cookie, 'Content-Type': 'application/json' }
  async function json(path, body) {
    const response = await fetch(origin + path, { headers, ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }), signal: AbortSignal.timeout(240000) })
    const value = await response.json()
    assert(response.ok, `HTTP ${response.status} at ${path}`)
    return value
  }
  api = (path, body) => json('/api/alaira/local-models' + path, body)
  async function rpc(method, request) {
    const result = await json('/api/' + method, { type: 'client-request', rpcId: crypto.randomUUID(), method, payload: { args: { request } } })
    assert.equal(result.result?.ok, true, `${method} failed`)
    return result.result.value
  }
  report.step = 'inventory'
  const inventory = await api('')
  const nativeBefore = inventory.engines.find(row => row.id === 'llamacpp')
  const driver = inventory.drivers.find(row => row.metadata.id === 'alaira-llamacpp')
  assert(driver && !driver.disposing, 'The real llama.cpp model driver must be registered and available')
  assert.equal(driver.metadata.apiVersion, 1)
  assert.equal(driver.metadata.kind, 'model')
  report.driver = driver.metadata
  assert.equal(nativeBefore.ownedProcess, false)
  report.checks.inventoryDidNotLoad = true
  assert.equal((await fetch(origin + '/api/alaira/local-models/chat/state')).status, 401)
  sessionId = (await rpc('session/create', { cwd })).sessionId
  await rpc('session/selectModel', { sessionId, provider: 'alaira-llamacpp', model: model.id })
  assert.equal((await api('/chat/state?sessionId=' + sessionId)).canSend, false)
  report.step = 'load'
  const start = performance.now()
  await api('/chat/load', { sessionId })
  report.loadMs = Math.round(performance.now() - start)
  const state = await api('/chat/state?sessionId=' + sessionId)
  assert.equal(state.canSend, true)
  report.configuration = { contextWindow: state.executionProfile?.contextWindow, maxTokens: state.executionProfile?.maxTokens, device: state.executionProfile?.device }
  assert.equal(report.configuration.device, values.gpu)
  const nativeAfter = (await api('')).engines.find(row => row.id === 'llamacpp')
  assert.equal(nativeAfter.contextWindowSource, 'native', 'Applied context must come from native /props readback')
  assert.equal(nativeAfter.contextWindow, report.configuration.contextWindow)
  report.configuration.contextWindowSource = nativeAfter.contextWindowSource
  report.loadedGpu = await gpuMemory()
  report.step = 'response'
  await rpc('session/prompt', { sessionId, requestId: crypto.randomUUID(), mode: 'queue', clientTimeZone: 'America/Costa_Rica', content: [{ type: 'text', text: 'Responde solamente Listo. No uses herramientas.' }] })
  await eventually(async () => {
    const projection = await rpc('session/projections', { sessionId })
    const page = await rpc('session/page', { address: { kind: 'session', sessionId }, throughSeq: projection.asOfSeq, maxMessages: 16 })
    assert(page.records.some(row => row.event?.type === 'turn/end'), 'Waiting for turn completion')
    const assistant = page.records.filter(row => row.event?.type === 'assistant/message')
    assert(assistant.some(row => row.event.data?.message?.content?.some(block => block.type === 'text' && block.text.trim())), 'No nonempty assistant response')
  }, 240000)
  const metrics = (await api('/chat/metrics?sessionId=' + sessionId)).request
  assert.equal(metrics.status, 'finished')
  report.response = { elapsedMs: metrics.elapsedMs, firstOutputMs: metrics.firstOutputMs, outputTokens: metrics.outputTokens, tokensPerSecond: metrics.effectiveTokensPerSecond }
  report.step = 'unload'
  await api('/chat/unload', { sessionId })
  const unloaded = await api('/chat/state?sessionId=' + sessionId)
  assert.equal(unloaded.state, 'unloaded')
  assert.equal(unloaded.canSend, false)
  report.afterGpu = await eventually(async () => {
    const after = await gpuMemory()
    assert(report.loadedGpu.usedMiB - after.usedMiB > 256, 'VRAM has not decreased measurably')
    return after
  }, 15000)
  report.checks.loadResponseUnload = true
  report.result = 'passed'
} catch (error) {
  report.error = String(error.message).replaceAll(home, '<smoke-home>').replaceAll(repo, '<repo>')
  process.exitCode = 1
} finally {
  if (sessionId && api) {
    try { await api('/chat/unload', { sessionId }) } catch { report.cleanupError = 'Could not confirm native Unload'; process.exitCode = 1 }
  }
  if (child?.exitCode === null) {
    child.send({ type: 'smoke-stop' })
    try {
      await once(child, 'exit', { signal: AbortSignal.timeout(10000) })
      assert.equal(child.exitCode, 0, 'Host failed during shutdown')
      report.checks.hostExitedCleanly = true
    }
    catch { report.cleanupError = 'Host shutdown not confirmed'; process.exitCode = 1 }
  }
  if (lock) {
    await lock.close()
    if (!report.cleanupError) await unlink(resolve(values.lock))
  }
  if (report.cleanupError) report.result = 'failed'
  report.finishedAt = new Date().toISOString()
  await writeFile(resolve(values.report), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify({ result: report.result, step: report.step, report: resolve(values.report), privateHome: home }))
}
