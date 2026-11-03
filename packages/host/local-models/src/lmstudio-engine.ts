/** Optional LM Studio connection; owns only instances explicitly loaded through Alaira. */
import { randomUUID } from 'node:crypto'
import type { LLMInfo, LMStudioClient, LLMLoadModelConfig } from '@lmstudio/sdk'
import type { LlamaCppEndpoint } from './llama-engine.ts'
import { LlamaCppAdapter } from './llama-adapter.ts'

/** Deployment limits remain independent of LM Studio's saved per-model settings. */
export interface LMStudioPolicy {
  baseURL:string
  contextWindow:number
  maxTokens:number
  device:string
  timeoutMs:number
  startupTimeoutMs:number
  idleSeconds:number
}

/** Connect through the official SDK, while chat transport continues through the Harness adapter. */
export class LMStudioEngine {
  private client:LMStudioClient|undefined
  private token=''
  private baseURL:string
  private catalogue:LLMInfo[]=[]
  private owned:{
    key:string
    id:string
    contextWindow?:number
    device?:string
    engineVersion?:string
    loadMs?:number
    instanceReference?:string
  }|undefined
  private appVersion:string|undefined
  private failure:string|undefined
  constructor(private readonly policy:LMStudioPolicy){this.baseURL=this.url(policy.baseURL)}
  private url(value:string):string{
    const url=new URL(value)
    if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new Error('LM Studio must use an HTTP loopback root such as http://127.0.0.1:1234')
    return url.origin
  }
  private async bounded<T>(operation:Promise<T>):Promise<T>{
    let timer:ReturnType<typeof setTimeout>|undefined
    try{return await Promise.race([operation,new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>reject(new Error('LM Studio did not respond before the configured deadline')),this.policy.timeoutMs)})])}finally{clearTimeout(timer)}
  }
  private safeError(error:unknown):Error{
    const message=error instanceof Error?error.message:'LM Studio request failed'
    return new Error(this.token?message.replaceAll(this.token,'[redacted]'):message)
  }
  private requireClient():LMStudioClient{if(!this.client)throw new Error('Connect to an existing local LM Studio server first');return this.client}

  /** Connect explicitly; neither imports the SDK nor probes ports during plugin activation.
   * @param baseURL Local HTTP root; omission uses deployment policy.
   * @param apiToken Optional local server token, held only in memory and excluded from diagnostics.
   */
  async connect(baseURL=this.policy.baseURL,apiToken=''):Promise<void>{
    const target=this.url(baseURL)
    if(apiToken.length>4096||/[\r\n]/.test(apiToken))throw new Error('Invalid local LM Studio token')
    await this.disconnect()
    const { LMStudioClient }=await import('@lmstudio/sdk')
    const client=new LMStudioClient({ baseUrl:target.replace(/^http:/,'ws:'),...(apiToken?{ apiToken }:{}),logger:{ info(){},warn(){},error(){},debug(){} } })
    try{
      const version=await this.bounded(client.system.getLMStudioVersion())
      const models=await this.bounded(client.system.listDownloadedModels('llm'))
      this.client=client;this.baseURL=target;this.token=apiToken;this.appVersion=version.version
      this.catalogue=models.filter(model=>model.deviceIdentifier===null);this.failure=undefined
    }catch(error){await client[Symbol.asyncDispose]();throw new Error('Cannot connect to LM Studio. Start its local server and check the address and optional local token.',{ cause:error })}
  }

  /** Read cached downloaded models without a network probe or model load.
   * @returns Native local metadata; no invented file paths or compatibility guarantees.
   */
  get models(){return this.catalogue.map(model=>({
    id:model.modelKey,
    name:model.displayName,
    path:model.path,
    size:model.sizeBytes,
    format:model.format,
    ...(model.quantization?{ details:{ quantization_level:model.quantization.name } }:{}),
    capabilities:{ toolCalling:model.trainedForToolUse,vision:model.vision },
  }))}

  /** Query one owned native instance without resolving or loading a cold model.
   * @param model Downloaded model key.
   * @returns Native residency or an explicit unknown/error outcome.
   */
  async state(model:string):Promise<{ state:'ready'|'unloaded'|'error';error?:string;loadMs?:number }>{
    if(!this.client)return { state:'unloaded' }
    if(this.owned?.key!==model)return { state:'unloaded' }
    const owned=this.owned
    try{
      const actual=(await this.bounded(this.client.llm.listLoaded())).find(row=>row.identifier===owned.id)
      if(this.owned!==owned)throw new Error('LM Studio instance changed during observation; retry')
      if(!actual){if(owned.instanceReference)this.owned=undefined;return { state:'unloaded' }}
      const info=await this.bounded(actual.getModelInfo())
      if(this.owned!==owned)throw new Error('LM Studio instance changed during observation; retry')
      if(owned.instanceReference&&info.instanceReference!==owned.instanceReference)throw new Error('The LM Studio instance was replaced externally; load it explicitly again')
      if(info.deviceIdentifier!==null)throw new Error('Remote LM Link instances are excluded from local inference')
      owned.contextWindow=info.contextLength
      return { state:'ready',...(owned.loadMs===undefined?{}:{ loadMs:owned.loadMs }) }
    }catch(error){return { state:'error',error:this.safeError(error).message }}
  }

  /** Load a local-only model, choosing the pinned GPU from the selected engine's own inventory.
   * @param key Downloaded local model key; remote LM Link models are excluded.
   */
  async load(key:string):Promise<void>{
    const client=this.requireClient(),entry=this.catalogue.find(row=>row.modelKey===key)
    if(!entry)throw new Error('Refresh the local LM Studio inventory and choose a downloaded model')
    if(this.owned?.key===key&&(await this.state(key)).state==='ready')return
    await this.unload()
    const context=Math.min(this.policy.contextWindow,entry.maxContextLength)
    if(!Number.isInteger(context)||context<512)throw new Error('LM Studio did not report a usable context limit')
    const config:LLMLoadModelConfig={ engineConfigFileContents:'',contextLength:context,maxParallelPredictions:1,gpuStrictVramCap:true }
    let device='auto',engineVersion:string|undefined
    if(this.policy.device!=='auto'){
      if(entry.format!=='gguf')throw new Error('Pinned GPU selection currently requires a GGUF runtime in LM Studio')
      const survey=await this.bounded(client.runtime.surveyHardware({ type:'selected' }))
      const candidates=survey.engines.filter(engine=>engine.compatibility.status==='compatible'&&engine.supportedModelFormatNames.includes('GGUF'))
      if(candidates.length!==1)throw new Error('LM Studio did not identify one unambiguous selected runtime for this model format')
      const engine=candidates[0]
      if(!engine)throw new Error('LM Studio did not identify one unambiguous selected runtime for this model format')
      const gpus=engine.hardwareSurvey.gpuSurveyResult.gpuInfo
      if(gpus.some(gpu=>!Number.isInteger(gpu.deviceId)||gpu.deviceId<0)||new Set(gpus.map(gpu=>gpu.deviceId)).size!==gpus.length)throw new Error('LM Studio GPU inventory cannot establish distinct native device indices')
      const matches=gpus.filter(gpu=>gpu.name===this.policy.device&&Number.isInteger(gpu.deviceId)&&gpu.deviceId>=0)
      if(matches.length!==1)throw new Error(`The pinned GPU is missing or ambiguous in LM Studio: ${this.policy.device}`)
      const match=matches[0]
      if(!match)throw new Error(`The pinned GPU is missing or ambiguous in LM Studio: ${this.policy.device}`)
      config.gpu={ mainGpu:match.deviceId,disabledGpus:gpus.filter(gpu=>gpu.deviceId!==match.deviceId).map(gpu=>gpu.deviceId),ratio:'max' }
      device=match.name;engineVersion=engine.version
    }
    const id=`alaira-${randomUUID()}`,started=performance.now()
    this.owned={ key,id }
    try{
      const handle=await client.llm.load(key,{
        identifier:id,
        deviceIdentifier:null,
        config,
        signal:AbortSignal.timeout(this.policy.startupTimeoutMs),
        ttl:this.policy.idleSeconds,
        verbose:false,
      })
      const [actual,applied]=await Promise.all([this.bounded(handle.getModelInfo()),this.bounded(handle.getLoadConfig())])
      if(actual.deviceIdentifier!==null)throw new Error('LM Studio returned a remote instance for a local-only load')
      if(!Number.isInteger(actual.contextLength)||actual.contextLength<512||actual.contextLength>context)throw new Error('LM Studio did not respect the requested context bounds')
      const appliedGpu=applied.gpu
      if(config.gpu&&(!appliedGpu||appliedGpu.mainGpu!==config.gpu.mainGpu||!config.gpu.disabledGpus||!config.gpu.disabledGpus.every(gpu=>appliedGpu.disabledGpus?.includes(gpu))||appliedGpu.ratio===0||appliedGpu.ratio==='off'))throw new Error('LM Studio did not confirm the requested GPU isolation; the replacement will be unloaded')
      this.owned={
        key,
        id,
        instanceReference:actual.instanceReference,
        contextWindow:actual.contextLength,
        device,
        ...(engineVersion?{ engineVersion }:{}),
        loadMs:Math.round(performance.now()-started),
      }
      this.failure=undefined
    }catch(error){this.failure=this.safeError(error).message;try{await this.unload(key)}catch(cleanup){throw new Error(`LM Studio load failed and memory release could not be confirmed: ${this.safeError(cleanup).message}`)}throw this.safeError(error)}
  }

  /** Return an endpoint only for an already loaded instance; never performs JIT loading.
   * @param model Local model key selected by the chat.
   * @returns Private loopback transport parameters, excluded from public diagnostics.
   */
  async endpoint(model:string):Promise<LlamaCppEndpoint>{if((await this.state(model)).state!=='ready'||this.owned?.key!==model)throw new Error('Load the LM Studio model before sending a message');return { baseURL:`${this.baseURL}/v1`,apiKey:this.token||'lm-studio',model:this.owned.id }}

  /** Read applied context or declared cold bounds without starting a model.
   * @param model Downloaded model key.
   * @returns Context and output limits for the existing Harness adapter.
   */
  describe(model:string){const entry=this.catalogue.find(row=>row.modelKey===model);if(!entry)throw new Error('Unknown local LM Studio model');const contextWindow=this.owned?.key===model&&this.owned.contextWindow?this.owned.contextWindow:Math.min(this.policy.contextWindow,entry.maxContextLength);return { contextWindow,maxTokens:Math.min(this.policy.maxTokens,Math.floor(contextWindow/4)) }}

  /** Release only an Alaira-owned instance and confirm its disappearance.
   * @param model Optional local key; omission releases the owned instance, never unrelated loaded models.
   */
  async unload(model?:string):Promise<void>{
    if(!this.owned||model!==undefined&&this.owned.key!==model)return
    const client=this.requireClient(),id=this.owned.id
    const instance=(await this.bounded(client.llm.listLoaded())).find(row=>row.identifier===id)
    if(instance&&this.owned.instanceReference&&instance.instanceReference!==this.owned.instanceReference)throw new Error('The owned LM Studio identifier was replaced externally; inspect it in LM Studio before unloading')
    if(instance)await this.bounded(client.llm.unload(id,{ deviceIdentifier:null }))
    if((await this.bounded(client.llm.listLoaded())).some(row=>row.identifier===id))throw new Error('LM Studio still reports the owned instance after Unload')
    this.owned=undefined
  }
  /** Query app-owned residency without adopting external instances.
   * @returns Local keys whose owned native instance is still ready.
   */
  async residents():Promise<string[]>{return this.owned&&(await this.state(this.owned.key)).state==='ready'?[this.owned.key]:[]}
  /** Refresh downloaded inventory only after explicit connection; never starts a server or model.
   * @returns Public connection diagnostics without API tokens or native instance references.
   */
  async status(){
    if(this.client)try{this.catalogue=(await this.bounded(this.client.system.listDownloadedModels('llm'))).filter(row=>row.deviceIdentifier===null)}catch(error){this.catalogue=[];return { id:'lmstudio',name:'LM Studio',available:false,connected:true,baseURL:this.baseURL,models:[],error:this.safeError(error).message,installUrl:'https://lmstudio.ai/download' }}
    return { id:'lmstudio',name:'LM Studio',available:Boolean(this.client),connected:Boolean(this.client),version:this.appVersion,models:this.models,error:this.failure,baseURL:this.baseURL,loadMs:this.owned?.loadMs,applied:this.owned?{ contextWindow:this.owned.contextWindow,device:this.owned.device,engineVersion:this.owned.engineVersion }:null,installUrl:'https://lmstudio.ai/download' }
  }
  /** Unload owned memory and close SDK connections; tokens are never persisted. */
  async disconnect():Promise<void>{await this.unload();const client=this.client;this.client=undefined;this.catalogue=[];this.token='';this.appVersion=undefined;this.failure=undefined;if(client)await client[Symbol.asyncDispose]()}
}

/** Reuse Harness tool/message streaming without llama.cpp-specific request extensions. */
export class LMStudioAdapter extends LlamaCppAdapter {
  override providerInfo(provider:string){return { id:provider,name:'LM Studio local' }}
}
