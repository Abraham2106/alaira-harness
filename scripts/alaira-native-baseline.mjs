/** Run an isolated local campaign through the shipped web host. Never downloads assets. */
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { spawn, execFileSync } from 'node:child_process'
import { createReadStream, createWriteStream } from 'node:fs'
import { cp, lstat, mkdir, open, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const usage = 'node scripts/alaira-native-baseline.mjs --model <absolute.gguf> --runtime <absolute llama.cpp installation directory> --home <new absolute directory> --host-config <absolute.json> [--operation baseline|campaign]'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const hash = async path => { const h = createHash('sha256'); for await (const part of createReadStream(path)) h.update(part); return h.digest('hex') }
async function regular(path) { const s = await lstat(path); if (!s.isFile() || s.isSymbolicLink()) throw new Error(`Expected a regular file: ${path}`); return s }
async function main() {
  const { values } = parseArgs({ options: Object.fromEntries(['model', 'runtime', 'home', 'host-config', 'operation', 'base-prompt'].map(k => [k, { type: 'string' }])) })
  for (const key of ['model', 'runtime', 'home', 'host-config']) if (!values[key] || !isAbsolute(values[key])) throw new Error(`--${key} must be an absolute path. ${usage}`)
  const operation = values.operation ?? 'baseline'
  if (!['baseline', 'campaign'].includes(operation)) throw new Error('--operation must be baseline or campaign')
  let basePrompt = 'Follow the task instructions using only the available tools.\n'
  if (values['base-prompt']) {
    if (!isAbsolute(values['base-prompt']) || (await regular(values['base-prompt'])).size > 4096) throw new Error('--base-prompt must be an absolute regular file of at most 4096 bytes')
    basePrompt = await readFile(values['base-prompt'], 'utf8')
  }
  const basePromptSha256 = createHash('sha256').update(basePrompt).digest('hex')
  const model = resolve(values.model), runtime = resolve(values.runtime), home = resolve(values.home)
  let modelStat
  try { modelStat = await regular(model) } catch (e) { throw new Error(`Model unavailable: ${model}. Supply an existing complete GGUF. ${e.message}`) }
  const handle = await open(model, 'r'); const magic = Buffer.alloc(4)
  try { await handle.read(magic, 0, 4, 0) } finally { await handle.close() }
  if (magic.toString() !== 'GGUF') throw new Error('Model is not a GGUF file; partial downloads are not accepted')
  if (modelStat.size < 10 * 1024 * 1024) throw new Error('Model is too small for this baseline entry; supply an actual task-capable model, not the stories smoke fixture')
  let record
  try { record = JSON.parse(await readFile(join(runtime, 'installed.json'), 'utf8')) } catch (e) { throw new Error(`Missing or invalid app-owned runtime installed.json in ${runtime}: ${e.message}`) }
  if (typeof record.executable !== 'string' || isAbsolute(record.executable) || !/^[a-f0-9]{64}$/.test(record.executableSha256 ?? '')) throw new Error('Invalid app-owned llama.cpp runtime record')
  const executable = resolve(runtime, record.executable), rel = executable.slice(runtime.length)
  if (!rel.startsWith(sep) || rel.split(sep).includes('..')) throw new Error('Runtime executable must be inside the installation directory')
  await regular(executable)
  if (await hash(executable) !== record.executableSha256) throw new Error('Runtime executable digest does not match installed.json')
  const config = JSON.parse(await readFile(values['host-config'], 'utf8'))
  const allowed = ['catalogDirectory', 'evaluationGitExecutable', 'evaluationDocker', 'partitionSeed', 'repetitions', 'baselineSeed', 'baselineTemperature', 'baselineMaxTokens', 'proposerSeed', 'proposerTemperature', 'gateAblation', 'maxRounds', 'tauPar', 'candidateCount', 'rho', 'costBudget', 'campaignId']
  if (!config || typeof config !== 'object' || Array.isArray(config) || Object.keys(config).some(k => !allowed.includes(k))) throw new Error('Invalid host config or unsupported field')
  if (!isAbsolute(config.catalogDirectory ?? '')) throw new Error('host-config.catalogDirectory must be an absolute path')
  await mkdir(home, { recursive: false }) // Existing homes are never overwritten or reused.
  const workspace = join(home, 'workspace'), data = join(home, 'alaira'), modelId = randomUUID()
  await mkdir(workspace); await mkdir(data)
  execFileSync('git', ['init', '--quiet', workspace], { windowsHide: true })
  if (operation === 'campaign' || values['base-prompt']) {
    await mkdir(join(workspace, 'userland', 'prompts'), { recursive:true })
    await writeFile(join(workspace, 'userland', 'prompts', 'base.txt'), basePrompt)
    execFileSync('git', ['-C', workspace, 'add', '--', 'userland/prompts/base.txt'], { windowsHide:true })
    execFileSync('git', ['-C', workspace, '-c', 'user.name=Alaira Evaluation', '-c', 'user.email=alaira@localhost', '-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '--no-verify', '-m', 'Isolated evaluation base'], { windowsHide:true })
  }
  const modelSha = await hash(model)
  await writeFile(join(data, 'library.v2.json'), JSON.stringify({ version: 2, modelsRoot: join(home, 'models'), library: [{ id: modelId, name: basename(model), path: model, size: modelStat.size, sha256: modelSha, format: 'GGUF', engine: 'gguf', external: true }], downloads: [] }))
  await cp(runtime, join(data, 'engines', 'llama.cpp'), { recursive: true, errorOnExist: true })
  const probe = createServer(); await new Promise((ok, fail) => { probe.once('error', fail); probe.listen(0, '127.0.0.1', ok) })
  const port = probe.address().port; await new Promise((ok, fail) => probe.close(e => e ? fail(e) : ok()))
  const origin = `http://127.0.0.1:${port}`, observer = join(home, 'observer.mjs'), patch = join(home, 'patch.yml')
  const q = JSON.stringify
  await writeFile(observer, `import {writeFileSync} from 'node:fs'; export const inject=['connection','webServer']; export function apply(ctx){writeFileSync(${q(join(home, 'login.txt'))},ctx.connection.authenticatedUrl(${q(origin + '/')}),{mode:0o600});ctx.effect(()=>{const stop=m=>{if(m?.type==='stop')process.emit('SIGTERM')};process.on('message',stop);return()=>process.off('message',stop)})}`)
  const hostConfig = { ...config, campaignId: config.campaignId ?? ('baseline-' + randomUUID()), baselineEvidencePath: join(home, 'baseline-evidence.sqlite'), enabled: true, executionMode: operation, driverId: 'alaira-llamacpp', identityDriverId: 'alaira-llamacpp', identityModelId: modelId, gitRoot: workspace, profilesDirectory: join(home, 'profiles'), journalPath: join(home, 'journal.sqlite'), ledgerPath: join(home, 'ledger.sqlite') }
  const lines = [
    { id:'sandbox-policy', config:{ mode:'workspace-write', workspaceRoot:workspace } },
    { id:'workspace-controller', config:{ documentsDirectory:workspace } },
    ...['session-telemetry-otel','otel','desktop-product-telemetry','product-analytics','plugin-package-inventory-deepseek'].map(id=>({id,disabled:true})),
    { id:'session-log-deepseek', config:{ enabled:false } },
    { id:'alaira-local-models', config:{ dataDirectory:data, modelsRoot:join(home,'models'), ollamaBaseURL:'http://127.0.0.1:11434', qvacContextWindow:16384, qvacDevice:'cpu', qvacProbeTimeoutMs:60000, ollamaContextWindow:16384, llamaDevice:'auto', llamaGpuLayers:0, llamaContextWindow:8192, llamaMaxTokens:1024, llamaPreloadOnChatOpen:false } },
    { id:'agent-default-model', config:{ provider:'alaira-llamacpp', model:modelId } },
    { id:'alaira-audit', disabled:false, config:{ path:join(home,'audit.sqlite'), maxRecords:100000 } },
    { id:'alaira-self-improving', disabled:false, config:hostConfig },
    { id:'alaira-self-improving-lineage', disabled:false },
    { insert:[{ id:'baseline-observer', name:pathToFileURL(observer).href }] },
  ]
  await writeFile(patch, JSON.stringify(lines))
  const env = Object.fromEntries(Object.entries(process.env).filter(([k])=>!/KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|^DSH_/i.test(k)))
  Object.assign(env, { DSH_HOME:home, LOCALAPPDATA:join(home,'localappdata'), DSH_WORKSPACE_ROOT:workspace, DSH_TELEMETRY_DISABLED:'1', DSH_TELEMETRY_MODE:'DISABLED' })
  const output = createWriteStream(join(home, 'host.log'), { mode:0o600 })
  await once(output, 'open')
  const child = spawn(process.execPath, [join(repo,'apps/cli/lib/bin.js'),'--profile','web','--patch',patch,'--host','127.0.0.1','--port',String(port),'--no-open'], { cwd:workspace, env, windowsHide:true, stdio:['ignore',output,output,'ipc'] })
  const receipt = { startedAt:new Date().toISOString(), node:process.version, model:{ path:model, sha256:modelSha, size:modelStat.size, id:modelId }, runtime:{ executableSha256:record.executableSha256, version:record.version }, configuredRuntime:{ contextWindow:8192, maxTokens:1024, gpuLayers:0, device:'auto' }, effectiveRuntime:null, hostConfig, paths:{ home, audit:join(home,'audit.sqlite'), journal:hostConfig.journalPath, ledger:hostConfig.ledgerPath, evidence:hostConfig.baselineEvidencePath, profiles:hostConfig.profilesDirectory }, status:'failed' }
  let sessionId, cookie
  receipt.basePromptSha256 = basePromptSha256
  try {
    let login
    for (let n=0;n<240;n++) { if (child.exitCode !== null) throw new Error(`Host exited: ${child.exitCode}`); try { login=await readFile(join(home,'login.txt'),'utf8'); break } catch { await new Promise(ok=>setTimeout(ok,500)) } }
    if (!login || new URL(login).origin !== origin) throw new Error('Host did not provide a local authenticated URL; inspect host.log')
    let auth
    for (let n=0;n<120;n++) {
      if (child.exitCode !== null) throw new Error(`Host exited: ${child.exitCode}; inspect host.log`)
      try { auth = await fetch(login, { redirect:'manual', signal:AbortSignal.timeout(3000) }); break } catch { await new Promise(ok=>setTimeout(ok,500)) }
    }
    if (!auth) throw new Error('Host did not listen; inspect host.log')
    cookie = auth.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ')
    if (!cookie) throw new Error('Host authentication failed')
    const json = async (path, body) => {
      const response = await fetch(origin + path, { method:'POST', headers:{ cookie, 'Content-Type':'application/json' }, body:JSON.stringify(body), signal:AbortSignal.timeout(600000) })
      const value = await response.json()
      if (!response.ok) throw new Error(`Host HTTP ${response.status} at ${path}: ${JSON.stringify(value)}`)
      return value
    }
    const rpc = async (method, request) => {
      const value = await json('/api/' + method, { type:'client-request', rpcId:randomUUID(), method, payload:{ args:{ request } } })
      if (!value.result?.ok) throw new Error(`Host RPC failed: ${method}`)
      return value.result.value
    }
    sessionId = (await rpc('session/create', { cwd:workspace })).sessionId
    await rpc('session/selectModel', { sessionId, provider:'alaira-llamacpp', model:modelId })
    await json('/api/alaira/local-models/chat/load', { sessionId })
    const stateResponse = await fetch(`${origin}/api/alaira/local-models/chat/state?sessionId=${encodeURIComponent(sessionId)}`, { headers:{cookie}, signal:AbortSignal.timeout(10000) })
    if (!stateResponse.ok) throw new Error('Could not read the loaded model state')
    const state = await stateResponse.json()
    if (!state.canSend) throw new Error('Loaded model is not ready for inference')
    receipt.effectiveRuntime = state.executionProfile ?? null
    const response = await fetch(`${origin}/api/alaira/self-improving/${operation}/start`, { method:'POST', headers:{cookie, 'Content-Type':'application/json'}, body:JSON.stringify({ sessionId }), signal:AbortSignal.timeout(3600000) })
    const body = await response.text(); if (!response.ok) throw new Error(`Baseline HTTP ${response.status}: ${body}`)
    receipt[operation] = JSON.parse(body)
    if (operation === 'baseline') {
      const { CampaignEvidenceStore } = await import(pathToFileURL(join(repo, 'packages/alaira/task-suite/lib/index.js')).href)
      const evidence = new CampaignEvidenceStore(hostConfig.baselineEvidencePath)
      try { receipt.observations = evidence.read(receipt.baseline.evaluationId) } finally { evidence.close() }
      if (receipt.observations.length !== receipt.baseline.evidenceRecords) throw new Error('Baseline evidence count does not match its durable receipt')
    } else {
      const { SelfImprovingJournal } = await import(pathToFileURL(join(repo, 'packages/alaira/self-improving/lib/index.js')).href)
      const { CampaignEvidenceStore } = await import(pathToFileURL(join(repo, 'packages/alaira/task-suite/lib/index.js')).href)
      const journal = await SelfImprovingJournal.open(hostConfig.journalPath)
      const evidence = new CampaignEvidenceStore(hostConfig.baselineEvidencePath)
      try {
        receipt.evaluations = journal.readSteps().filter(row => row.campaignId === hostConfig.campaignId && ['evaluate', 'candidate_evaluate', 'merge_evaluate'].includes(row.step))
          .map(row => {
            if (typeof row.payload.evaluationId !== 'string') throw new Error('Missing durable campaign evaluation reference')
            const observations = evidence.read(row.payload.evaluationId)
            if (observations.length !== row.payload.executions?.required) throw new Error('Incomplete durable campaign observations')
            return { stage: row.step, evaluationId: row.payload.evaluationId, profileDigest: row.payload.profileDigest, observations }
          })
      } finally { evidence.close(); journal.close() }
    }
    receipt.status=`${operation}-returned`
  } catch(e) { receipt.error=String(e.message); process.exitCode=1 }
  finally {
    if (sessionId && cookie && child.exitCode === null) {
      try { const response = await fetch(`${origin}/api/alaira/local-models/chat/unload`, { method:'POST', headers:{cookie, 'Content-Type':'application/json'}, body:JSON.stringify({sessionId}), signal:AbortSignal.timeout(60000) }); if (!response.ok) throw new Error('unload rejected') }
      catch { receipt.cleanupError='Could not confirm model unload'; process.exitCode=1 }
    }
    if (child.exitCode === null) { child.send({type:'stop'}); await new Promise(ok=>{ child.once('exit',ok); setTimeout(()=>{child.kill();ok()},10000).unref() }) }
    receipt.finishedAt=new Date().toISOString(); await writeFile(join(home,'receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'}); console.log(JSON.stringify({status:receipt.status,receipt:join(home,'receipt.json'),error:receipt.error}))
  }
}
main().catch(e=>{ console.error(`${e.message}\n${usage}`); process.exitCode=1 })
