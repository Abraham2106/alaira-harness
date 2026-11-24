import { createHash, randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import { RoutedModelDriver, type DriverId, type DriverModelIdentity } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { modelDriver } from './model-driver.ts'
import { driverAuditFromContext } from './driver-audit.ts'
import { LlmError, type AdapterRegistrationHandle } from '@deepseek-ai/dsh-llm'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { request } from 'node:http'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { basename, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import z from '@deepseek-ai/schemastery'
import { activateLocalModel, getLocalSelection } from './activation.ts'
import { catalogueFiles, object, searchCatalogue, variantEvaluations } from './catalog.ts'
import { featuredPublishers } from './publishers.ts'
import { estimateFit, hardware } from './hardware.ts'
import { defaultRootRecord, digestSource, LocalLibrary, modelFiles, proposedModelsRoot, type LibraryEntry } from './library.ts'
import { QvacAdapter } from './qvac-adapter.ts'
import { annotateLibraryFits } from './fit-verdict.ts'
import { CatalogueCache } from './catalog-cache.ts'
import { ollamaBlobPresent, OllamaLifecycle } from './engines.ts'
import { OllamaChatRuntime } from './ollama-chat-runtime.ts'
import { LlamaCppLifecycle } from './llama-engine.ts'
import { NativeModelOwnership } from './native-ownership.ts'
import { LlamaCppAdapter } from './llama-adapter.ts'
import { LocalEngineScheduler } from './engine-scheduler.ts'
import { llamaEngine } from './llama-driver.ts'
import { VerifiedModels } from './model-verification.ts'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-subprocess'
import { LlamaCppPool } from './llama-pool.ts'
import { ChatResidency } from './chat-residency.ts'
import { ModelProfileFactory, ProfiledLlamaRuntime } from './model-factory.ts'
import { discoverLocalModels, pickLocalModelPath } from './local-model-discovery.ts'
import { ModelDefinitions, parseModelDefinition, type ModelDefinition } from './model-definitions.ts'
import { LocalMetrics } from './local-metrics.ts'
import { ExecutionProfiles, toolManifest } from './execution-profiles.ts'
import { LocalEngineRegistry } from './engine-registry.ts'
import { LMStudioEngine, LMStudioAdapter } from './lmstudio-engine.ts'

export const name = 'alaira-local-models'
export const inject = ['webServer', 'connection', 'settings', 'agentDefaultModel', 'llm', 'sessionQuery', 'sessionController', 'alairaDrivers', 'subprocess']
export interface Config {
  /** Private host directory for local model inventory, profiles and managed runtimes. */
  dataDirectory: string
  /** User-selected model asset directory; changing it does not move existing assets. */
  modelsRoot: string
  /** Configured local Ollama HTTP endpoint. */
  ollamaBaseURL: string
  /** Context ceiling requested from the QVAC adapter. */
  qvacContextWindow:number
  /** Explicit QVAC CPU or GPU backend; not evidence of a particular GPU. */
  qvacDevice:'cpu'|'gpu'
  /** Timeout in milliseconds for the bounded QVAC SDK health probe. */
  qvacProbeTimeoutMs:number
  /** Context ceiling used for local Ollama chat allocation. */
  ollamaContextWindow:number
  /** Deployment context ceiling; the factory may lower it for model and memory limits. */
  llamaContextWindow:number
  /** llama.cpp GPU layer request; minus one requests automatic full offload. */
  llamaGpuLayers:number
  /** Deadline in milliseconds for managed llama.cpp startup. */
  llamaStartupTimeoutMs:number
  /** Deployment output-token ceiling used by the llama.cpp adapter and factory. */
  llamaMaxTokens:number
  /** Default llama.cpp sampling temperature. */
  llamaTemperature:number
  /** Default llama.cpp nucleus sampling probability. */
  llamaTopP:number
  /** Whether the llama.cpp chat adapter requests thinking behavior. */
  llamaThinking:boolean
  /** Idle interval in seconds before the managed llama.cpp runtime sleeps. */
  llamaIdleSeconds:number
  /** llama.cpp prompt cache memory request in MiB. */
  llamaPromptCacheMiB:number
  /** Explicit opt-in for loading the selected model when opening a chat. */
  llamaPreloadOnChatOpen:boolean
  /** Configured local GPU name or auto selection; explicit unavailable devices fail. */
  llamaDevice:string
  /** Lower context target for factory memory planning, still bounded by model capacity. */
  factoryMinimumContext:number
  /** Memory reserve in MiB withheld by the advisory factory planner. */
  factoryMemoryReserveMiB:number
  /** Fraction of estimated remaining memory allocated to advisory KV planning. */
  factoryKvMemoryFraction:number
  /** Maximum request measurements retained by the local metrics owner. */
  metricsMaxRequests:number
  /** Interval in milliseconds between hardware-memory samples while observed. */
  metricsSampleMs:number
  /** Explicit endpoint of an already running LM Studio server; no automatic installation. */
  lmStudioBaseURL:string
  /** Requested context ceiling for LM Studio local inference. */
  lmStudioContextWindow:number
  /** Default output-token cap for the LM Studio adapter. */
  lmStudioMaxTokens:number
  /** Timeout in milliseconds for LM Studio control requests. */
  lmStudioTimeoutMs:number
}

/** Stable model-set digest: raw bytes for one GGUF, ordered member manifest for a sharded GGUF. */
function modelArtifactIdentity(entry: LibraryEntry):
  | { source: 'artifact-sha256'; digest: string }
  | { source: 'artifact-set-sha256'; digest: string } {
  if (!entry.parts?.length) return { source: 'artifact-sha256', digest: entry.sha256 }
  const members = entry.parts.map(({ file, size, sha256 }) => ({ file: basename(file), size, sha256 }))
  return { source: 'artifact-set-sha256', digest: createHash('sha256').update(JSON.stringify({ format: 'GGUF-shards-v1', members })).digest('hex') }
}
export const Config: z<Config> = z.object({ dataDirectory: z.string().required(), modelsRoot: z.string().required(), ollamaBaseURL: z.string().required(),qvacContextWindow:z.number().step(1).min(256).max(131072).required(),qvacDevice:z.union(['cpu','gpu']).required(),qvacProbeTimeoutMs:z.number().step(1).min(1000).max(300000).required(),ollamaContextWindow:z.number().step(1).min(256).max(131072).required(),llamaContextWindow:z.number().step(1).min(512).max(65536).default(65536),llamaGpuLayers:z.number().step(1).min(-1).max(999).default(-1),llamaStartupTimeoutMs:z.number().step(1).min(10000).max(600000).default(180000),llamaMaxTokens:z.number().step(1).min(16).max(8192).default(8192),llamaTemperature:z.number().min(0).max(2).default(1),llamaTopP:z.number().min(0).max(1).default(0.95),llamaThinking:z.boolean().default(false),llamaIdleSeconds:z.number().step(1).min(10).max(86400).default(300),llamaPromptCacheMiB:z.number().step(1).min(0).max(4096).default(256),llamaPreloadOnChatOpen:z.boolean().default(false),llamaDevice:z.string().default('auto'),factoryMinimumContext:z.number().step(1).min(512).max(65536).default(16384),factoryMemoryReserveMiB:z.number().step(1).min(0).max(8192).default(512),factoryKvMemoryFraction:z.number().min(0.1).max(0.9).default(0.5),metricsMaxRequests:z.number().step(1).min(1).max(1024).default(128),metricsSampleMs:z.number().step(1).min(250).max(60000).default(2500),lmStudioBaseURL:z.string().default('http://127.0.0.1:1234'),lmStudioContextWindow:z.number().step(1).min(512).max(65536).default(16384),lmStudioMaxTokens:z.number().step(1).min(16).max(8192).default(2048),lmStudioTimeoutMs:z.number().step(1).min(1000).max(60000).default(5000) })
const BASE = '/api/alaira/local-models'
interface Connection { admit(request:{ headers:IncomingMessage['headers'] }):{ rejection:401|403 }|{ peer:{ principal:{ kind:string } } } }
function send(res: ServerResponse, status: number, value: unknown) {res.statusCode = status; res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(value))}
async function body(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') throw new Error('Content-Type must be application/json')
  const chunks:Buffer[]=[];let size=0;for await (const value of req as AsyncIterable<Buffer>){size+=value.byteLength;if(size>16384)throw new Error('Request body too large');chunks.push(value)}
  return object(JSON.parse(Buffer.concat(chunks,size).toString('utf8')))
}
function text(value: Record<string, unknown>, key: string) {const item = value[key]; if (typeof item !== 'string' || !item || item.length > 4096) throw new Error(`Invalid ${key}`); return item}
function requestUrl(req: IncomingMessage): URL {
  if (!req.url) throw new Error('Request URL is required')
  return new URL(req.url, 'http://localhost')
}
function primaryVariant(definition: ModelDefinition) {
  const variant = definition.variants[0]
  if (!variant) throw new Error('Model definition is missing its primary variant')
  return variant
}
async function ollamaState(baseURL: string) {
  try {
    const response = await fetch(`${baseURL}/api/tags`, { signal: AbortSignal.timeout(2500), redirect: 'error' })
    if (!response.ok) throw new Error(`Ollama HTTP ${response.status}`)
    const data = object(await response.json()); if (!Array.isArray(data.models)) throw new Error('Invalid Ollama model list')
    let version: string | undefined
    try {
      const versionResponse = await fetch(`${baseURL}/api/version`, { signal: AbortSignal.timeout(2500), redirect: 'error' })
      if (versionResponse.ok) { const versionBody = object(await versionResponse.json()); if (typeof versionBody.version === 'string' && versionBody.version.length > 0 && versionBody.version.length < 64) version = versionBody.version }
    } catch (error) { void error }
    return { id: 'ollama', name: 'Ollama', available: true, ...(version ? { version } : {}), models: data.models.filter((value) => {const model = object(value); return !/(?:^|[:/-])cloud(?:$|[:/-])/i.test(String(model.name))}), installUrl: 'https://ollama.com/download/windows', capabilities: { installedModels: true, pull: true, activation: true, ggufImport: true } }
  } catch (error) {return { id: 'ollama', name: 'Ollama', available: false, models: [], error: error instanceof TypeError && error.message === 'fetch failed' ? 'Ollama is not running or is not reachable at 127.0.0.1:11434.' : error instanceof Error ? error.message : String(error), installUrl: 'https://ollama.com/download/windows', capabilities: { installedModels: false, pull: false, activation: false, ggufImport: false } }}
}
/** Register local routes on the existing authenticated Harness listener. */
export function apply(ctx: Context, config: Config) {
  if (config.ollamaBaseURL !== 'http://127.0.0.1:11434') throw new Error('Local Ollama must use http://127.0.0.1:11434')
  if (!process.env['QVAC_RPC_INIT_TIMEOUT_MS']) process.env['QVAC_RPC_INIT_TIMEOUT_MS'] = String(config.qvacProbeTimeoutMs)
  let rootRecord: string | undefined
  try { rootRecord = defaultRootRecord() } catch (error) { void error; rootRecord = undefined }
  const library = new LocalLibrary(config.dataDirectory, config.modelsRoot, fetch, rootRecord)
  const cache = new CatalogueCache(join(config.dataDirectory,'catalog-cache'))
  const ollama = new OllamaLifecycle(()=>library.state.modelsRoot,config.ollamaBaseURL,{ directory:join(config.dataDirectory,'engines','ollama'),gpuName:config.llamaDevice,contextLength:config.ollamaContextWindow })
  const ollamaChat = new OllamaChatRuntime(ollama, {
    contextWindow: config.ollamaContextWindow,
    idleSeconds: config.llamaIdleSeconds,
    startupTimeoutMs: config.llamaStartupTimeoutMs,
    pinnedGpuName: config.llamaDevice,
  })
  const ready = library.init()
  const connection = Reflect.get(ctx, 'connection') as Connection
  const verified = new VerifiedModels()
  const metrics=new LocalMetrics(config.llamaDevice,{ maxRequests:config.metricsMaxRequests,memorySampleMs:config.metricsSampleMs })
  const profiles=new ExecutionProfiles(join(config.dataDirectory,'execution-profiles.v1.json'))
  const definitions=new ModelDefinitions(join(config.dataDirectory,'model-definitions.v1.json'))
  const factory=new ModelProfileFactory(join(config.dataDirectory,'profiles'),{ contextWindow:config.llamaContextWindow,maxTokens:config.llamaMaxTokens,minimumContext:Math.min(config.factoryMinimumContext,config.llamaContextWindow),memoryReserveMiB:config.factoryMemoryReserveMiB,kvMemoryFraction:config.factoryKvMemoryFraction,device:config.llamaDevice },verified,()=>hardware(library.state.modelsRoot),definitions)
  const verifyModel = async (id:string) => {
    await ready
    const entry = library.state.library.find(row => row.id === id); if (!entry) throw new Error('Unknown local model')
    for(const member of modelFiles(entry))await verified.verify(member)
    return entry
  }
  const qvacModels=()=>library.state.library.filter((row)=>{const variant=definitions.resolve(row.sha256);return !variant||variant.engines.includes('qvac')})
  const qvac = new QvacAdapter(qvacModels, verifyModel, undefined, {
    contextWindow: config.qvacContextWindow,
    device: config.qvacDevice,
    probeTimeoutMs: config.qvacProbeTimeoutMs,
  }, async (id) => {
    await definitions.ready;const entry=library.state.library.find(row=>row.id===id);if(!entry)throw new Error('Unknown local model')
    const variant=definitions.resolve(entry.sha256);if(variant&&!variant.engines.includes('qvac'))throw new Error('This model definition does not declare QVAC support')
    return variant?.engineDefaults?.qvac??{ load:{},generation:{} }
  })
  const nativeOwnership = new NativeModelOwnership(join(config.dataDirectory,'gpu-ownership.v1.sqlite'))
  const llamaRuntime = new LlamaCppPool(() => new LlamaCppLifecycle(join(config.dataDirectory,'engines','llama.cpp'),{ contextWindow:config.llamaContextWindow,gpuLayers:config.llamaGpuLayers,startupTimeoutMs:config.llamaStartupTimeoutMs,idleSeconds:config.llamaIdleSeconds,promptCacheMiB:config.llamaPromptCacheMiB,device:config.llamaDevice }, ctx.subprocess,nativeOwnership))
  const lmStudio = new LMStudioEngine({
    baseURL: config.lmStudioBaseURL,
    contextWindow: config.lmStudioContextWindow,
    maxTokens: config.lmStudioMaxTokens,
    device: config.llamaDevice,
    timeoutMs: config.lmStudioTimeoutMs,
    startupTimeoutMs: config.llamaStartupTimeoutMs,
    idleSeconds: config.llamaIdleSeconds,
  })
  const scheduler = new LocalEngineScheduler()
  const engines=new LocalEngineRegistry(scheduler)
  const profiledRuntime = new ProfiledLlamaRuntime(
    llamaRuntime,
    factory,
    () => library.state.library,
    config.llamaStartupTimeoutMs,
    () => engines.unloadAll('alaira-llamacpp'),
  )
  const selection = async (rawId:string) => {
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(rawId)) throw new Error('Invalid Session identity')
    using observed = await ctx.sessionQuery.observeSession(SessionId(rawId))
    const projected = observed.projections?.values.modelSelection
    const selected = projected?.next ?? projected?.lastUsed
    if (selected) return { provider:selected.provider,model:selected.model }
    if (observed.events.some(event=>event.type==='model/selection'||event.type==='request/header')) throw new Error('Session model selection projection is unavailable')
    return ctx.agentDefaultModel.currentSelection()
  }
  const retainingSelections = new Set<string>()
  const llama: LlamaCppAdapter = new LlamaCppAdapter(() => library.state.library,verifyModel,profiledRuntime,{ contextWindow:config.llamaContextWindow,maxTokens:config.llamaMaxTokens,temperature:config.llamaTemperature,topP:config.llamaTopP,thinking:config.llamaThinking },(options):Promise<void>=>chat.admit(options),async (id)=>{await ready;const entry=library.state.library.find(row=>row.id===id);if(!entry)throw new Error('Unknown local model');const native=await llamaRuntime.modelStatus(id);return factory.describe(entry,native?.residency==='ready'||native?.residency==='sleeping')},(options,parameters,tools)=>{
    if(options.purpose!==undefined)return
    const actual=factory.current(options.model);if(!actual)throw new LlmError('The applied model profile is unavailable. Unload and load the model again.','INVALID_REQUEST')
    const manifest=toolManifest(tools),binding=options.sessionId?profiles.binding(String(options.sessionId)):null
    if(binding){
      const saved=profiles.get(binding),defaults=primaryVariant(saved.definition).defaults
      if(primaryVariant(saved.definition).sha256!==actual.modelSha256||saved.engine.version!==actual.engineVersion||saved.engine.device!==actual.device||defaults.load.contextWindow!==actual.contextWindow||defaults.load.cacheType!==actual.cacheType||JSON.stringify(defaults.generation)!==JSON.stringify(parameters)||saved.tools.schemaSha256!==manifest.schemaSha256)throw new LlmError('The restored profile differs from the active model, engine, parameters or tools. Restore it again, or detach the profile to use the current settings.','INVALID_REQUEST')
    }
    metrics.execution(options,{ parameters,tools:manifest,profileFingerprint:actual.fingerprint })
  },(options,timing)=>{metrics.nativeTiming(options,timing)},scheduler)
  let activeAudit: ReturnType<typeof driverAuditFromContext>
  ctx.inject(['alairaAudit'], (scoped) => {
    activeAudit = driverAuditFromContext(scoped)
    scoped.effect(() => () => { activeAudit = undefined })
  })
  const usageAudit: NonNullable<ReturnType<typeof driverAuditFromContext>> = {
    append: record => activeAudit?.append(record) ?? Promise.resolve(),
  }
  // oxlint-disable-next-line prefer-const -- assigned once after the drivers that close over it are built
  let resolveEngineIdentity: ((engine:'ollama'|'qvac'|'lmstudio',model:string)=>Promise<DriverModelIdentity>)|undefined
  const llamaDriver = modelDriver({
    apiVersion: 1, id: brandString<DriverId>('alaira-llamacpp'), kind: 'model',
    implementation: { name: 'alaira-llamacpp-bridge', version: '1' }, tools: 'declarative',
    samplingSeed: 'uint32',
  }, llama, async () => { await llama.dispose(); await llamaRuntime.dispose() }, usageAudit, async (provider, model) => {
    if(provider!=='alaira-llamacpp')throw new Error('Native identity route does not match llama.cpp')
    const entry=await verifyModel(model),native=await llamaRuntime.status()
    return {
      ...modelArtifactIdentity(entry),engine:'llama.cpp',
      ...(native.version?{ version:native.version }:{}),
      ...(native.deviceName?{ device:native.deviceName }:native.device?{ device:native.device }:{}),
    }
  })
  ctx.effect(() => ctx.alairaDrivers.registerModel(llamaDriver))
  ctx.effect(() => engines.register(llamaEngine(llamaRuntime,llama,llamaDriver)))
  const chat: ChatResidency = new ChatResidency(join(config.dataDirectory,'chat-settings.v1.json'),engines,selection,{ autoLoadOnChatOpen:config.llamaPreloadOnChatOpen,maxResidentModels:1 },async(rawId,selected)=>{using observed=await ctx.sessionQuery.observeSession(SessionId(rawId),{ projectionMode:'none' });if(!observed.events.some(event=>event.type==='model/selection'||event.type==='request/header')){retainingSelections.add(rawId);try{await ctx.sessionController.selectModel({ sessionId:SessionId(rawId),...selected,onlyIfUnselected:true })}finally{retainingSelections.delete(rawId)}}},(selected,milliseconds)=>{metrics.prepared(selected,milliseconds)})
  const lmStudioAdapter=new LMStudioAdapter(()=>lmStudio.models,(id)=>{const model=lmStudio.models.find(row=>row.id===id);if(!model)throw new Error('Unknown downloaded LM Studio model');return Promise.resolve(model)},{ startModel:model=>lmStudio.endpoint(model.id) },{ contextWindow:config.lmStudioContextWindow,maxTokens:config.lmStudioMaxTokens,temperature:config.llamaTemperature,topP:config.llamaTopP,dialect:'openai' },options=>chat.admit(options),async (id)=>{await lmStudio.state(id);return lmStudio.describe(id)})
  const publish=(engine:'ollama'|'qvac'|'lmstudio',close:()=>Promise<void>)=>{
    const provider=`alaira-${engine}`
    const driver=new RoutedModelDriver({
      apiVersion:1,id:brandString<DriverId>(provider),kind:'model',tools:'declarative',
      implementation:{ name:`alaira-${engine}-bridge`,version:'1' },
    },provider,ctx.llm,close,usageAudit,async (_provider,model,signal)=>{
      signal?.throwIfAborted()
      if(!resolveEngineIdentity)throw new Error('Native model identity resolver is not ready')
      const identity=await resolveEngineIdentity(engine,model)
      signal?.throwIfAborted()
      return identity
    })
    ctx.effect(()=>ctx.alairaDrivers.registerModel(driver))
    return driver
  }
  const ollamaDriver=publish('ollama',()=>scheduler.control(async()=>{await ollamaChat.unload();await ollama.dispose()}))
  const qvacDriver=publish('qvac',()=>scheduler.control(()=>qvac.dispose()))
  const lmStudioDriver=publish('lmstudio',async()=>{await lmStudioAdapter.dispose();await scheduler.control(()=>lmStudio.disconnect())})
  const localDrivers=[llamaDriver,ollamaDriver,qvacDriver,lmStudioDriver]
  ctx.effect(()=>engines.register({ provider:'alaira-ollama',model:ollamaDriver,canonicalModel:model=>model.replace(/:latest$/, ''),state:model=>ollamaChat.state(model),load:async (model)=>{if((await ollamaChat.state(model)).state!=='ready')await ollamaChat.unload();return ollamaChat.load(model)},unload:model=>ollamaChat.unload(model),residents:()=>ollamaChat.residents() }))
  ctx.effect(()=>engines.register({ provider:'alaira-qvac',model:qvacDriver,state:model=>qvac.modelState(model),load:model=>qvac.loadModel(model),unload:model=>qvac.unloadModel(model),residents:()=>Promise.resolve(qvac.residentModels) }))
  ctx.effect(()=>engines.register({ provider:'alaira-lmstudio',model:lmStudioDriver,state:model=>lmStudio.state(model),load:model=>lmStudio.load(model),unload:model=>lmStudio.unload(model),residents:()=>lmStudio.residents() }))
  const chatReady=Promise.all([ready,definitions.ready,profiles.ready]).then(()=>chat.init())
  const ollamaDefinition=async(model:string)=>{
    await definitions.ready
    const response=await fetch(`${config.ollamaBaseURL}/api/tags`,{ signal:AbortSignal.timeout(5000),redirect:'error' })
    if(!response.ok)throw new Error('Ollama model inventory is unavailable')
    const inventory=object(await response.json())
    const canonical=(name:string)=>name.lastIndexOf(':')>name.lastIndexOf('/')?name:`${name}:latest`
    const matches=Array.isArray(inventory.models)?inventory.models.map(object).filter(row=>typeof row.name==='string'&&canonical(row.name)===canonical(model)):[]
    const match=matches.length===1?matches[0]:undefined
    const digest=typeof match?.digest==='string'?match.digest:undefined
    if(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))throw new Error('Ollama did not report a unique local manifest digest')
    const variant=definitions.resolve(digest)
    if(variant&&variant.format!=='ollama-manifest')throw new Error('Manifest digest conflicts with a different definition format')
    return { digest,defaults:variant?.defaults??{ load:{},generation:{} } }
  }
  const ollamaVersion=async()=>{
    const response=await fetch(`${config.ollamaBaseURL}/api/version`,{ signal:AbortSignal.timeout(5000),redirect:'error' })
    const version=object(await response.json()).version
    if(!response.ok||typeof version!=='string'||!/^[-\w.+]{1,100}$/.test(version))throw new Error('Ollama version readback unavailable')
    return version
  }
  resolveEngineIdentity=async(engine,model)=>{
    if(engine==='qvac'){
      const entry=await verifyModel(model)
      return { ...modelArtifactIdentity(entry),engine:'QVAC',device:config.qvacDevice }
    }
    if(engine==='ollama'){
      const declared=await ollamaDefinition(model)
      return { source:'manifest-sha256',engine:'Ollama',digest:declared.digest,version:await ollamaVersion(),device:config.llamaDevice }
    }
    const state=await lmStudio.status()
    if(!state.models.some(row=>row.id===model))throw new Error('LM Studio did not report the selected local model')
    return {
      source:'provider-reported',engine:'lmstudio',
      ...(state.version?{ version:state.version }:{}),
      ...((state.applied?.device??config.llamaDevice)?{ device:state.applied?.device??config.llamaDevice }:{}),
    }
  }
  const useInChat=async(sessionId:string,engine:string,model:string,expectedRevision?:number)=>{
    await selection(sessionId)
    if(expectedRevision!==undefined&&chat.operationRevision!==expectedRevision)throw new Error('Model replacement was superseded by another memory action')
    if(engine!=='llamacpp'&&!engines.supports(`alaira-${engine}`))throw new Error('Unknown local engine')
    if(engine==='ollama'){await ollama.start();await activateLocalModel(ctx,{ engine,model },config.ollamaContextWindow,(await ollamaDefinition(model)).defaults.generation)}else if(engine==='llamacpp'||engine==='qvac')await verifyModel(model)
    if(expectedRevision!==undefined&&chat.operationRevision!==expectedRevision)throw new Error('Model replacement was superseded by another memory action')
    retainingSelections.add(sessionId)
    try{await ctx.sessionController.selectModel({ sessionId:SessionId(sessionId),provider:`alaira-${engine}`,model })}finally{retainingSelections.delete(sessionId)}
    if(expectedRevision!==undefined&&chat.operationRevision!==expectedRevision)throw new Error('Model replacement was superseded by another memory action')
    return chat.load(sessionId)
  }
  library.onCompleted=async(row,sessionId)=>{await chatReady;const entry=library.state.library.find(model=>model.sha256===row.sha256&&model.size===row.size&&JSON.stringify(model.parts)===JSON.stringify(row.parts));if(!entry)throw new Error('Completed model is absent from the verified library');await useInChat(sessionId,'llamacpp',entry.id)}
  void chatReady.then(async () => {
    for (const row of library.state.downloads) await library.completeUse(row)
  }).catch((error:unknown)=>{ctx.logger.warn(error)})
  ctx.on('llm/request-dispatch', (dispatch)=>{
    metrics.dispatched(dispatch)
    const bound=dispatch.purpose===undefined&&dispatch.sessionId?profiles.binding(String(dispatch.sessionId)):null
    if(!bound)return
    const saved=profiles.get(bound);if(saved.engine.id!=='ollama')return
    const expected=primaryVariant(saved.definition).defaults.generation,actual=dispatch.parameters
    if(dispatch.provider!=='alaira-ollama'||actual.maxTokens!==expected.maxTokens||actual.temperature!==expected.temperature||actual.topP!==expected.topP||dispatch.tools.schemaSha256!==saved.tools.schemaSha256||JSON.stringify(dispatch.tools.names)!==JSON.stringify(saved.tools.names))throw new LlmError('Outgoing settings or tools differ from the restored Ollama profile. Restore or detach its checks.','INVALID_REQUEST')
  })
  ctx.on('llm/stream', async function* (options,next) {
    await profiles.ready
    const binding=options.purpose===undefined&&options.sessionId?profiles.binding(String(options.sessionId)):null
    if(binding&&options.provider!==`alaira-${profiles.get(binding).engine.id}`)throw new LlmError('Detach the restored execution profile before changing provider.','INVALID_REQUEST')
    if(!options.provider.startsWith('alaira-')){yield* next();return}
    await chatReady
    const stream=options.provider==='alaira-llamacpp'?next():scheduler.stream(async function*(){await chat.admit(options)
      if(options.provider==='alaira-ollama'&&options.purpose===undefined){
        const identity=await ollamaDefinition(options.model),native=await ollamaChat.state(options.model),version=await ollamaVersion()
        if(native.state!=='ready'||native.manifestSha256!==identity.digest||native.contextWindow===undefined)throw new LlmError('Ollama cannot confirm the loaded manifest and context. Reload the model.','INVALID_REQUEST')
        metrics.nativeExecution(options, {
          manifestSha256: identity.digest,
          engineVersion: version,
          contextWindow: native.contextWindow,
          device: config.llamaDevice,
        })
        if(binding){const saved=profiles.get(binding);if(identity.digest!==primaryVariant(saved.definition).sha256||native.contextWindow!==saved.contextWindow||version!==saved.engine.version||config.llamaDevice!==saved.engine.device)throw new LlmError('Native Ollama state differs from the restored profile. Restore or detach its checks.','INVALID_REQUEST')}
      }
      yield* next()},options.signal)
    yield* metrics.observe(options,stream)
  })
  ctx.effect(() => ctx.llm.registerAdapter(['alaira-qvac'], qvac))
  ctx.effect(() => ctx.llm.registerAdapter(['alaira-llamacpp'], llama))
  let lmStudioRegistration:AdapterRegistrationHandle|undefined
  ctx.effect(()=>{const registration=ctx.llm.registerAdapter(['alaira-lmstudio'],lmStudioAdapter);lmStudioRegistration=registration;return()=>{if(lmStudioRegistration===registration)lmStudioRegistration=undefined;registration()}})
  const refreshLMModels=()=>{if(!lmStudioRegistration)throw new Error('LM Studio adapter is not mounted');lmStudioRegistration.replace(['alaira-lmstudio'])}
  ctx.on('api-session/view-opened', (address) => { if(address.kind==='session')void chatReady.then(()=>chat.opened(String(address.sessionId))).catch((error:unknown)=>{ctx.logger.warn(error)}) })
  ctx.on('session/event', (session, event) => { if (event.type === 'model/selection' && !retainingSelections.has(String(session.id))) void chatReady.then(()=>chat.opened(String(session.id))).catch((error:unknown)=>{ctx.logger.warn(error)}) })
  ctx.effect(async () => {
    await ready
    return async () => {
      const results=await Promise.allSettled([library.close(),...localDrivers.map(driver=>driver.dispose())])
      const failures=results.filter(result=>result.status==='rejected').map((result):unknown=>result.reason)
      try { nativeOwnership.close() } catch (error) { failures.push(error) }
      if(failures.length)throw new AggregateError(failures,'Local engine cleanup failed')
    }
  })
  let qvacHealth:{ available:boolean;pending:boolean;checked:boolean;error?:string }={ available:false,pending:false,checked:false }
  const qvacState = () => {
    const available=qvacHealth.available||qvac.residentModels.length>0
    return { id:'qvac',name:'QVAC',...qvacHealth,available,models:available?qvacModels():[],installUrl:'https://docs.qvac.tether.io/sdk/',capabilities:{ activation:available,ggufImport:available } }
  }
  const route = (suffix: string, method: 'GET'|'POST', action: (req: IncomingMessage, res: ServerResponse) => Promise<unknown>) => ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: BASE + suffix, handler: async (req, res) => {
    const admission = connection.admit(req); if ('rejection' in admission) {send(res, admission.rejection, { error: 'Local authentication required' }); return}
    if(suffix==='/activate'||suffix.startsWith('/chat/')||suffix.startsWith('/library/')||suffix.startsWith('/definitions')||suffix.startsWith('/engine/')||suffix.startsWith('/profiles')||suffix.startsWith('/lmstudio/')){if(admission.peer.principal.kind!=='owner'){send(res,403,{ error:'Local model and file controls require the local owner' });return}}
    if (req.method !== method) {res.setHeader('allow', method); send(res, 405, { error: 'Method not allowed' }); return}
    try {await chatReady; send(res, 200, await action(req,res))}
    catch (error) {send(res, 400, { error: error instanceof Error ? error.message : String(error) })}
  } }))
  route('/lmstudio/connect','POST',async (req)=>{const data=await body(req);if(data.apiToken!==undefined&&typeof data.apiToken!=='string')throw new Error('Invalid LM Studio token');return scheduler.control(async()=>{await lmStudio.connect(data.baseURL===undefined?config.lmStudioBaseURL:text(data,'baseURL'),typeof data.apiToken==='string'?data.apiToken:'');refreshLMModels();return lmStudio.status()})})
  route('/lmstudio/refresh','POST',async()=>scheduler.control(async()=>{const state=await lmStudio.status();refreshLMModels();return state}))
  route('/lmstudio/disconnect','POST',async()=>scheduler.control(async()=>{await lmStudio.disconnect();refreshLMModels();return { disconnected:true }}))
  route('/definitions','GET',()=>Promise.resolve({ version:1,definitions:definitions.list() }))
  route('/definitions/save','POST',async (req)=>{const value=await body(req);return scheduler.control(()=>definitions.save(value))})
  route('/chat/state','GET',async (req)=>{
    const state=await chat.state(requestUrl(req).searchParams.get('sessionId')??'')
    const resident=state.provider==='alaira-llamacpp'&&(state.state==='ready'||state.state==='sleeping')
    return { ...state,...(resident?{ executionProfile:factory.current(state.model) }:{}) }
  })
  route('/chat/configuration','GET',async (req)=>{
    const sessionId=requestUrl(req).searchParams.get('sessionId')??'',selected=await selection(sessionId)
    if(selected.provider==='alaira-qvac')return { ...await qvac.configurationState(selected.model),sessionId,provider:selected.provider }
    if(selected.provider==='alaira-ollama'){
      const declared=await ollamaDefinition(selected.model),native=await ollamaChat.state(selected.model)
      return { sessionId,provider:selected.provider,engine:'ollama',identity:{ kind:'ollama-manifest',sha256:declared.digest },requested:{ modelId:selected.model,fingerprint:JSON.stringify([declared.digest,declared.defaults]),contextWindow:config.ollamaContextWindow,maxTokens:Math.min(declared.defaults.generation.maxTokens??2048,Math.floor(config.ollamaContextWindow/2)),cacheType:null,device:config.llamaDevice,requested:declared.defaults },applied:native.state==='ready'&&native.contextWindow!==undefined?{ contextWindow:native.contextWindow,cacheType:null,device:config.llamaDevice }:null,generationApplied:null,state:native.state,reloadRequired:false }
    }
    if(selected.provider!=='alaira-llamacpp')throw new Error('Declarative configuration is currently supported by llama.cpp and QVAC')
    const entry=library.state.library.find(row=>row.id===selected.model);if(!entry)throw new Error('Unknown local model')
    const native=await llamaRuntime.modelStatus(entry.id)
    const applied=native&&(native.residency==='ready'||native.residency==='sleeping')?factory.current(entry.id):undefined
    const requested=await factory.preview(entry,native?.version??'uninstalled')
    return {
      sessionId,
      provider: selected.provider,
      requested,
      applied: applied ?? null,
      reloadRequired:
        applied !== undefined &&
        (JSON.stringify(requested.requested?.load ?? {}) !== JSON.stringify(applied.requested?.load ?? {})),
      declarations: definitions.resolve(entry.sha256) ?? null,
    }
  })
  route('/chat/configuration/save','POST',async (req)=>{
    const data=await body(req),selected=await selection(text(data,'sessionId'))
    if(selected.provider==='alaira-ollama')return scheduler.control(async()=>{
      const native=await ollamaDefinition(selected.model)
      const draft=parseModelDefinition({ version:1,model:`ollama/${native.digest}`,variants:[{ sha256:native.digest,format:'ollama-manifest',engines:['ollama'],capabilities:{ toolCalling:'unknown',vision:'unknown' },defaults:{ load:data.load,generation:data.generation } }] })
      await activateLocalModel(ctx,{ engine:'ollama',model:selected.model },config.ollamaContextWindow,primaryVariant(draft).defaults.generation,false)
      try{return await definitions.save(draft)}catch(error){
        await activateLocalModel(ctx,{ engine:'ollama',model:selected.model },config.ollamaContextWindow,native.defaults.generation,false)
        throw error
      }
    })
    if(selected.provider==='alaira-qvac')return scheduler.control(async()=>{
      const entry=library.state.library.find(row=>row.id===selected.model);if(!entry)throw new Error('Unknown local model')
      const previous=definitions.list().find(row=>row.variants.some(variant=>variant.sha256===entry.sha256))
      const variant=previous?.variants.find(row=>row.sha256===entry.sha256)??{ sha256:entry.sha256,format:'gguf',engines:[],capabilities:{ toolCalling:'unknown',vision:'unknown' },defaults:{ load:{},generation:{} } }
      return definitions.save({ version:1,model:previous?.model??`local/${entry.sha256}`,variants:[...(previous?.variants.filter(row=>row.sha256!==entry.sha256)??[]),{ ...variant,engines:[...new Set([...variant.engines,'qvac'])],engineDefaults:{ qvac:{ load:data.load,generation:data.generation } } }] })
    })
    if(selected.provider!=='alaira-llamacpp')throw new Error('Declarative configuration is currently supported by llama.cpp and QVAC')
    const entry=library.state.library.find(row=>row.id===selected.model);if(!entry)throw new Error('Unknown local model')
    return scheduler.control(async()=>{
      const previous=definitions.list().find(row=>row.variants.some(variant=>variant.sha256===entry.sha256))
      const variant=previous?.variants.find(row=>row.sha256===entry.sha256)??{ sha256:entry.sha256,format:'gguf',engines:['llamacpp'],capabilities:{ toolCalling:'unknown',vision:'unknown' },...(entry.repo&&entry.revision&&entry.file?{ source:{ repo:entry.repo,revision:entry.revision,file:entry.file } }:{}) }
      const draft=parseModelDefinition({ version:1,model:previous?.model??`local/${entry.sha256}`,variants:[...(previous?.variants.filter(row=>row.sha256!==entry.sha256)??[]),{ ...variant,defaults:{ load:data.load,generation:data.generation } }] })
      const draftVariant=draft.variants.find(row=>row.sha256===entry.sha256)
      if(!draftVariant)throw new Error('Draft model definition is missing the selected variant')
      await factory.preview(entry,'draft',draftVariant.defaults)
      return definitions.save(draft)
    })
  })
  route('/chat/reload','POST',async (req)=>{
    const id=text(await body(req),'sessionId'),before=await selection(id)
    await chat.unload(id)
    const after=await selection(id)
    if(before.provider!==after.provider||before.model!==after.model)throw new Error('Model selection changed during reload; load the new selection explicitly')
    return chat.load(id)
  })
  route('/chat/metrics','GET',async (req)=>{
    const sessionId=requestUrl(req).searchParams.get('sessionId')??'',selected=await selection(sessionId)
    const native=selected.provider==='alaira-llamacpp'?await llamaRuntime.modelStatus(selected.model):selected.provider==='alaira-ollama'?await ollamaChat.state(selected.model):selected.provider==='alaira-lmstudio'?await lmStudio.state(selected.model):undefined
    return { sessionId,...selected,request:metrics.request(sessionId,selected),preparation:metrics.preparation(selected),loadMs:native?.loadMs??null,memory:await metrics.memory(),scope:{ load:selected.provider==='alaira-ollama'?'ollama-load-duration':selected.provider==='alaira-lmstudio'?'lmstudio-sdk-load-and-confirmation':'native-process-preparation',firstOutput:'host-observed-first-stream-output',rate:'output-tokens-per-entire-request-second',vram:'whole-selected-device',ram:'whole-system' } }
  })
  route('/profiles','GET',async (req)=>{
    const sessionId=requestUrl(req).searchParams.get('sessionId')
    const selected=sessionId?await selection(sessionId):null
    return { version:1,sessionId:sessionId??null,provider:selected?.provider??null,model:selected?.model??null,captureSupported:selected!==null&&['alaira-llamacpp','alaira-ollama'].includes(selected.provider),profiles:profiles.list(),activeProfile:sessionId?profiles.binding(sessionId):null }
  })
  route('/profiles/import','POST',async (req)=>{const value=await body(req);return scheduler.control(()=>profiles.save(value))})
  route('/profiles/export','GET',async(req,res)=>{
    await profiles.ready
    const saved=profiles.get(requestUrl(req).searchParams.get('id')??'')
    res.setHeader('content-disposition',`attachment; filename="alaira-profile-${saved.id}.json"`)
    return saved
  })
  route('/profiles/save','POST',async (req)=>{
    const sessionId=text(await body(req),'sessionId')
    return scheduler.control(async()=>{
      const selected=await selection(sessionId)
      if(selected.provider==='alaira-ollama'){
        const native = await ollamaChat.state(selected.model),
          identity = await ollamaDefinition(selected.model),
          last = metrics.request(sessionId, selected),
          parameters = last?.dispatch?.parameters
        if(config.llamaDevice==='auto'||native.state!=='ready'||native.contextWindow===undefined||last?.nativeExecution?.manifestSha256!==identity.digest||last.nativeExecution.contextWindow!==native.contextWindow||last.nativeExecution.device!==config.llamaDevice||last.nativeExecution.engineVersion!==await ollamaVersion()||last.status!=='finished'||!last.dispatch||parameters?.maxTokens===undefined||parameters.temperature===undefined||parameters.topP===undefined)throw new Error('Complete a request with explicit output, temperature and top-p settings while the Ollama model is loaded before saving')
        return profiles.save({ version:1,id:randomUUID(),createdAt:new Date().toISOString(),engine:{ id:'ollama',version:await ollamaVersion(),device:config.llamaDevice },contextWindow:native.contextWindow,shards:[],tools:last.dispatch.tools,definition:{ version:1,model:`ollama/${identity.digest}`,variants:[{ sha256:identity.digest,format:'ollama-manifest',engines:['ollama'],capabilities:{ toolCalling:'unknown',vision:'unknown' },defaults:{ load:{},generation:parameters } }] } })
      }
      if(selected.provider!=='alaira-llamacpp')throw new Error('Execution profile capture currently requires llama.cpp or Ollama')
      const entry = library.state.library.find(row => row.id === selected.model),
        actual = factory.current(selected.model),
        native = await llamaRuntime.modelStatus(selected.model),
        last = metrics.request(sessionId, selected)
      if(!entry||!actual||!native||!['ready','sleeping'].includes(native.residency)||!last||last.status!=='finished'||!last.execution||last.execution.profileFingerprint!==actual.fingerprint)throw new Error('Load the model and complete a request with the current configuration before saving a reproducible profile')
      const declaration=definitions.list().find(row=>row.variants.some(variant=>variant.sha256===entry.sha256))
      const source=declaration?.variants.find(row=>row.sha256===entry.sha256)?.source
      return profiles.save({ version:1,id:randomUUID(),createdAt:new Date().toISOString(),engine:{ id:'llamacpp',version:actual.engineVersion,device:actual.device },shards:modelFiles(entry).map(part=>part.sha256),tools:last.execution.tools,definition:{ version:1,model:declaration?.model??`local/${entry.sha256}`,variants:[{ sha256:entry.sha256,format:'gguf',engines:['llamacpp'],...(source?{ source }:{}),capabilities:{ toolCalling:'unknown',vision:'unknown' },defaults:{ load:{ contextWindow:actual.contextWindow,cacheType:actual.cacheType },generation:last.execution.parameters } }] } })
    })
  })
  route('/profiles/detach','POST',async (req)=>{const sessionId=text(await body(req),'sessionId');await selection(sessionId);return scheduler.control(async()=>{await profiles.bind(sessionId,null);return { ok:true }})})
  route('/profiles/restore','POST',async (req)=>{
    const data=await body(req),sessionId=text(data,'sessionId'),saved=profiles.get(text(data,'id'))
    await selection(sessionId)
    if(saved.engine.id==='ollama'){
      await ollama.start()
      if(config.llamaDevice==='auto'||config.llamaDevice!==saved.engine.device||await ollamaVersion()!==saved.engine.version)throw new Error('The installed Ollama version or pinned GPU differs from the profile')
      const response=await fetch(`${config.ollamaBaseURL}/api/tags`,{ signal:AbortSignal.timeout(5000),redirect:'error' }),inventory=object(await response.json())
      const candidates=Array.isArray(inventory.models)?inventory.models.map(object).filter(row=>row.digest===primaryVariant(saved.definition).sha256&&typeof row.name==='string'):[]
      if(!response.ok||!candidates.length)throw new Error('The exact native Ollama manifest is not installed')
      const candidate=candidates[0]
      if(!candidate||typeof candidate.name!=='string')throw new Error('The exact native Ollama manifest is not installed')
      const model=candidate.name,expectedRevision=chat.operationRevision+1
      await chat.unload(sessionId)
      await scheduler.control(async()=>{if(chat.operationRevision!==expectedRevision)throw new Error('Profile restore was superseded');await definitions.save(saved.definition)})
      await useInChat(sessionId,'ollama',model,expectedRevision)
      return scheduler.control(async()=>{
        const selected=await selection(sessionId),native=await ollamaChat.state(model)
        if(chat.operationRevision!==expectedRevision+1||selected.provider!=='alaira-ollama'||selected.model!==model)throw new Error('Profile restore was superseded; no binding applied')
        if(native.state!=='ready'||native.contextWindow!==saved.contextWindow||(await ollamaDefinition(model)).digest!==primaryVariant(saved.definition).sha256||await ollamaVersion()!==saved.engine.version){await ollamaChat.unload(model);throw new Error('Native Ollama configuration differs; the model was unloaded')}
        await profiles.bind(sessionId,saved.id);return { restored:true,profile:saved.id,toolsCheck:'enforced-before-next-request' }
      })
    }
    const entry=library.state.library.find(row=>JSON.stringify(modelFiles(row).map(part=>part.sha256))===JSON.stringify(saved.shards))
    if(!entry)throw new Error('The exact model shards are not registered in the library. Import or download them first.')
    if(config.llamaDevice!=='auto'&&config.llamaDevice!==saved.engine.device)throw new Error('The saved profile targets another GPU; the pinned GPU policy was preserved')
    const expectedRevision=chat.operationRevision+1
    await chat.unload(sessionId)
    await scheduler.control(async()=>{
      if(chat.operationRevision!==expectedRevision)throw new Error('Profile restoration was superseded by another memory action')
      await factory.preview(entry,saved.engine.version,primaryVariant(saved.definition).defaults)
      const previous=definitions.list().find(row=>row.variants.some(variant=>variant.sha256===entry.sha256))
      await definitions.save({
        version: 1,
        model: previous?.model ?? saved.definition.model,
        variants: [
          ...(previous?.variants.filter(row => row.sha256 !== entry.sha256) ?? []),
          primaryVariant(saved.definition),
        ],
      })
    })
    await useInChat(sessionId,'llamacpp',entry.id,expectedRevision)
    return scheduler.control(async()=>{
      const selected=await selection(sessionId)
      if(chat.operationRevision!==expectedRevision+1||selected.provider!=='alaira-llamacpp'||selected.model!==entry.id)throw new Error('Profile restoration was superseded; no profile binding was applied')
      const actual=factory.current(entry.id),load=primaryVariant(saved.definition).defaults.load
      if(!actual||actual.engineVersion!==saved.engine.version||actual.device!==saved.engine.device||actual.contextWindow!==load.contextWindow||actual.cacheType!==load.cacheType){await llamaRuntime.stop(entry.id);throw new Error('The installed engine, device or native fitted settings differ from the profile. The new model was unloaded; no reproducible run was claimed.')}
      await profiles.bind(sessionId,saved.id)
      return { restored:true,profile:saved.id,toolsCheck:'enforced-before-next-request' }
    })
  })
  route('/chat/load','POST',async req=>chat.load(text(await body(req),'sessionId')))
  route('/chat/use','POST',async (req)=>{
    const data=await body(req),sessionId=text(data,'sessionId'),engine=text(data,'engine'),model=text(data,'model')
    return useInChat(sessionId,engine,model)
  })
  route('/chat/unload','POST',async req=>chat.unload(text(await body(req),'sessionId')))
  route('/chat/settings','POST',async req=>chat.configure(await body(req)))
  route('', 'GET', async () => {
    const llamaStatus = await llamaRuntime.status()
    const host = await hardware(library.state.modelsRoot)
    const published = await annotateLibraryFits(library.state.library.map(row => ({ ...row, digestSource: digestSource(row) })), { preview: row => factory.preview(row, llamaStatus.version ?? 'uninstalled'), hardware: host, policy: { memoryReserveMiB: config.factoryMemoryReserveMiB, kvMemoryFraction: config.factoryKvMemoryFraction }, gpuLayers: config.llamaGpuLayers, engine: 'llamacpp', qvacContextWindow: config.qvacContextWindow, qvacDevice: config.qvacDevice })
    let suggested: string | undefined
    try { suggested = proposedModelsRoot() } catch (error) { void error; suggested = undefined }
    const qvacEngine = qvacState()
    const qvacModelsList = qvacEngine.available
      ? published
        .filter(row => qvacModels().some(candidate => candidate.id === row.id))
        .map(({ fit: _fit, ...row }) => row)
      : []
    return {
      drivers: ctx.alairaDrivers.list(),
      engines: [
        { ...llamaStatus, preloadError: llama.preloadError, models: published },
        { ...await ollamaState(config.ollamaBaseURL), ...await ollama.status() },
        { ...qvacEngine, models: qvacModelsList },
        await lmStudio.status(),
      ],
      library: published,
      hardware: host,
      settings: {
        modelsRoot: library.state.modelsRoot,
        proposedModelsRoot: suggested,
        llamaContextWindow: config.llamaContextWindow,
        ...chat.settings,
      },
      selected: getLocalSelection(ctx),
      downloads: library.state.downloads,
    }
  })
  route('/catalog', 'GET', async (req) => {const query=requestUrl(req).searchParams.get('q') ?? '';return cache.get(`search:${query}`,()=>searchCatalogue(query))})
  route('/catalog/publishers', 'GET', async () => cache.get('publishers', featuredPublishers))
  route('/catalog/files', 'GET', async (req) => {
    const repo = requestUrl(req).searchParams.get('repo') ?? ''
    const [metadata, host] = await Promise.all([cache.get(`files:${repo}`,()=>catalogueFiles(repo)), hardware(library.state.modelsRoot)])
    return {
      ...metadata,
      files: metadata.files.map(file => ({
        ...file,
        fit: estimateFit(file.size, host.ramAvailableBytes, Math.max(0, ...host.gpus.map(gpu => gpu.vramBytes))),
        evaluations: variantEvaluations(file.file, metadata.evaluations).evaluations,
      })),
    }
  })
  route('/fit','GET',async (req)=>{const model=requestUrl(req).searchParams.get('model');if(!model)throw new Error('A registered local model id is required');return { engine:'qvac',model,advisory:true,assessment:await qvac.assess(model) }})
  route('/engine/probe','POST',async (req)=>{
    if(text(await body(req),'engine')!=='qvac')throw new Error('Explicit probing is currently available for QVAC')
    qvacHealth={ available:false,pending:true,checked:false }
    try{await qvac.probe();qvacHealth={ available:true,pending:false,checked:true }}
    catch (error) {
      qvacHealth = { available: false, pending: false, checked: true, error: error instanceof Error ? error.message : String(error) }
      throw error
    }
    return qvacState()
  })
  route('/storage/space', 'POST', async req => ({ diskAvailableBytes: await library.volumeFreeBytes(text(await body(req), 'modelsRoot')) }))
  route('/settings', 'POST', async (req) => {const data = await body(req); await library.setRoot(text(data, 'modelsRoot'), data.migrate === true); return { modelsRoot: library.state.modelsRoot }})
  route('/download', 'POST', async (req) => {const data = await body(req);if(data.useInSessionId!==undefined){const admission=connection.admit(req);if('rejection'in admission||admission.peer.principal.kind!=='owner')throw new Error('Automatic chat loading requires the local owner');await selection(text(data,'useInSessionId'))}const row=await library.enqueue(text(data, 'repo'), text(data, 'revision'), text(data, 'file'));if(data.useInSessionId!==undefined){row.useInSessionId=text(data,'useInSessionId');await library.persist();await library.completeUse(row)}return row})
  route('/download/cancel', 'POST', async (req) => {await library.pause(text(await body(req), 'id')); return { ok: true }})
  route('/download/resume', 'POST', async (req) => {library.resume(text(await body(req), 'id')); return { ok: true }})
  route('/download/delete', 'POST', async (req) => {await library.deleteDownload(text(await body(req), 'id')); return { ok: true }})
  route('/engine/start','POST',async (req)=>{const engine=text(await body(req),'engine');if(engine==='llamacpp'){const selected=getLocalSelection(ctx);if(selected?.engine!=='llamacpp')throw new Error('Choose a downloaded GGUF and use it in chat before starting llama.cpp');await llama.activate(selected.model);return llamaRuntime.status()}if(engine!=='ollama')throw new Error('Use Load in the chat to prepare the QVAC model');return ollama.start()})
  route('/engine/stop','POST',async (req)=>{const engine=text(await body(req),'engine');if(engine==='llamacpp')return scheduler.control(()=>llamaRuntime.stop());if(engine!=='ollama')throw new Error('Use Unload in the chat to release the retained QVAC model');return ollama.stop()})
  route('/engine/install','POST',async (req)=>{const engine=text(await body(req),'engine');if(engine==='llamacpp')return llamaRuntime.install();if(engine!=='ollama')throw new Error('QVAC runtime is managed by the Alaira environment');return ollama.install()})
  route('/engine/install/cancel','POST',async (req)=>{const engine=text(await body(req),'engine');if(engine==='llamacpp')return llamaRuntime.cancelInstall();if(engine!=='ollama')throw new Error('Unknown managed engine installer');return ollama.cancelInstall()})
  let pickerOpen=false
  route('/library/pick','POST',async (req)=>{const kind=text(await body(req),'kind');if(kind!=='file'&&kind!=='folder')throw new Error('Choose file or folder');if(pickerOpen)throw new Error('A file selection dialog is already open');pickerOpen=true;try{return { path:await pickLocalModelPath(kind) }}finally{pickerOpen=false}})
  route('/library/discover','POST',async req=>discoverLocalModels(text(await body(req),'path')))
  route('/library/import', 'POST', async (req) => {const data=await body(req);const entry=await library.importFile(text(data, 'path'));if(data.sessionId!==undefined){const sessionId=text(data,'sessionId');try{return { model:entry,chat:await useInChat(sessionId,'llamacpp',entry.id) }}catch(error){return { model:entry,activationError:error instanceof Error?error.message:String(error) }}}return entry})
  route('/library/relink','POST',async (req)=>{const data=await body(req);const id=text(data,'id');return scheduler.control(async()=>{await llamaRuntime.stop(id);await qvac.unloadModel(id);return { model:await library.relocate(id,text(data,'path')) }})})
  route('/library/remove', 'POST', async (req) => {const data = await body(req); await library.remove(text(data, 'id'), data.deleteFile === true); return { ok: true }})
  route('/library/import-ollama', 'POST', async (req) => {
    const data = await body(req); const entry = library.state.library.find(row => row.id === text(data, 'id'))
    if (!entry) throw new Error('Unknown library model')
    await verifyModel(entry.id)
    const model = text(data, 'name'); if (!/^[a-z0-9][a-z0-9._-]{0,79}$/.test(model)) throw new Error('Choose a lowercase model name')
    const files:Record<string,string>={}
    for(const member of modelFiles(entry)){
      if (await ollamaBlobPresent(config.ollamaBaseURL, member.sha256) === true) { files[basename(member.path)] = `sha256:${member.sha256}`; continue }
      await new Promise<void>((resolve, reject) => {
        const upload = request(`${config.ollamaBaseURL}/api/blobs/sha256:${member.sha256}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': member.size }, timeout: 600_000 }, (response) => {
          response.resume(); response.once('end', () => {if(response.statusCode === 201 || response.statusCode === 200)resolve();else reject(new Error(`Ollama blob upload HTTP ${response.statusCode}`))})
        })
        upload.on('error', reject); upload.on('timeout', () => upload.destroy(new Error('Ollama import timed out')))
        void pipeline(createReadStream(member.path), upload).catch(reject)
      })
      files[basename(member.path)]=`sha256:${member.sha256}`
    }
    const response = await fetch(`${config.ollamaBaseURL}/api/create`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, files, stream: false }), signal: AbortSignal.timeout(600_000), redirect: 'error' })
    const result = object(await response.json()); if (!response.ok || result.error) throw new Error(typeof result.error==='string'?result.error:`Ollama import HTTP ${response.status}`)
    return { ok: true, model, engine: 'ollama' }
  })
  route('/activate','POST',async (req)=>{
    const data=await body(req),engine=text(data,'engine'),model=text(data,'model'),provider=`alaira-${engine}`
    if(engine==='llamacpp'){await llama.activate(model);await ctx.agentDefaultModel.saveSelection({ provider,model });return { engine,model,provider }}
    if(!engines.supports(provider))throw new Error('Unknown local engine')
    await engines.load({ provider,model })
    return scheduler.control(async()=>{
      const native=await engines.state({ provider,model })
      if(native.state!=='ready'&&native.state!=='sleeping')throw new Error('Model activation was superseded before publication')
      if(engine==='ollama')return activateLocalModel(ctx,{ engine,model },config.ollamaContextWindow,(await ollamaDefinition(model)).defaults.generation)
      await ctx.agentDefaultModel.saveSelection({ provider,model });return { engine,model,provider }
    })
  })
}
