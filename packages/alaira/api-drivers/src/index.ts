/** Optional API driver publication and per-request estimated cost admission over existing providers. */
import { Context, Service, type Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { DriverId } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { DriverError } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type {} from '@deepseek-ai/dsh-agent'
import type { GenerateOptions, LlmCallConfig, StreamChunk } from '@deepseek-ai/dsh-llm'
import { LlmError } from '@deepseek-ai/dsh-llm'
import { estimateRequest, validatePolicy } from './estimate.ts'
import { ApiModelDriver } from './bridge.ts'
import type { ApiDriversConfig, RequestPolicy } from './types.ts'
export type * from './types.ts'

declare module '@deepseek-ai/cordis' { interface Context { alairaApiDrivers:ApiDrivers } }

const Policy:z<RequestPolicy>=z.object({
  inputMicroUsdPerMillion:z.number().required(),outputMicroUsdPerMillion:z.number().required(),
  maxEstimatedMicroUsd:z.number().required(),maxOutputTokens:z.number().required(),overheadTokens:z.number().required(),
  validUntil:z.string().required(),source:z.string().required(),
})
interface RuntimeConfig {
  /** Exact provider routes protected by estimated cost admission; registration does not connect. */
  providers: string[]
  /** Live exact-model tariff snapshots; missing or invalid policy denies protected requests. */
  policies: Volatile<ApiDriversConfig['policies']>
}

const Schema=z.object({
  providers:z.array(z.string()).default(['openrouter','deepseek-official']),
  policies:z.transform(z.dict(z.dict(Policy)),(policies)=>{
    for(const [provider,models] of Object.entries(policies)){
      if(!provider)throw new Error('API policies require nonempty provider ids')
      for(const [model,policy] of Object.entries(models)){
        if(!model)throw new Error('API policies require exact nonempty model ids')
        validatePolicy(policy)
      }
    }
    return policies
  },true).default({}).volatile(),
})

function validateConfig(config:ApiDriversConfig):ApiDriversConfig{
  if(config.providers.some(provider=>!provider)||new Set(config.providers).size!==config.providers.length){
    throw new Error('Protected API provider routes must be nonempty and unique')
  }
  for(const [provider,models] of Object.entries(config.policies)){
    if(!config.providers.includes(provider))throw new Error('API policy names an unprotected provider route')
    for(const [model,policy] of Object.entries(models)){
      if(!model)throw new Error('API policies require exact nonempty model ids')
      validatePolicy(policy)
    }
  }
  return config
}

/** Tariffs are explicit deployment configuration; a missing or expired tariff never authorizes a request. */
export class ApiDrivers extends Service {
  static inject=['llm','alairaDrivers']
  static Config=Schema
  private readonly providers:Set<string>

  constructor(private readonly owner:Context,private readonly config:RuntimeConfig){
    super(owner,'alairaApiDrivers')
    this.providers=new Set(config.providers)
    validateConfig({ providers:config.providers,policies:config.policies.get() })
    for(const provider of this.providers){
      const driver=new ApiModelDriver({
        apiVersion:1,id:brandString<DriverId>(`api:${provider}`),kind:'model',tools:'declarative',
        implementation:{ name:'harness-api-route-bridge',version:'1' },
      },provider,owner.llm)
      owner.effect(()=>owner.alairaDrivers.registerModel(driver))
    }
    owner.on('llm/stream',(request,next)=>this.guard(request,next))
    // Agent sessions may name no output cap; the owner's tariff supplies one before admission.
    owner.on('agent/request',async(_payload,next)=>this.limitOutput(await next()))
  }

  private limitOutput(proposed:LlmCallConfig):LlmCallConfig{
    if(!this.providers.has(proposed.provider))return proposed
    const cap=this.config.policies.get()[proposed.provider]?.[proposed.model]?.maxOutputTokens
    return cap===undefined?proposed:{ ...proposed,maxTokens:Math.min(proposed.maxTokens??cap,cap) }
  }

  /** Inspect declarations without resolving credentials, loading catalogs or making network requests.
   * @returns Protected routes, registration facts and the count of explicitly configured model tariffs.
   */
  status():{ provider:string;adapterRegistered:boolean;configuredModels:number }[]{
    const registered=new Set(this.owner.llm.listProviders().map(provider=>provider.id))
    return [...this.providers].map(provider=>({
      provider,adapterRegistered:registered.has(provider),configuredModels:Object.keys(this.config.policies.get()[provider]??{}).length,
    }))
  }

  private async *guard(request:GenerateOptions,next:()=>AsyncIterable<StreamChunk>):AsyncIterable<StreamChunk>{
    if(!this.providers.has(request.provider)){yield* next();return}
    const policies=this.config.policies.get()
    validateConfig({ providers:[...this.providers],policies })
    const policy=policies[request.provider]?.[request.model]
    // Missing policy rejects before catalog or credential resolution as well as before generation.
    if(!policy)throw new LlmError('Configure a request cost limit and tariff for this API model','INVALID_CONFIG')
    if(request.signal?.aborted)throw DriverError.fromSignal(request.signal)
    const model=await this.owner.llm.resolveModelInfo(request.provider,request.model,request.signal)
    if(request.signal?.aborted)throw DriverError.fromSignal(request.signal)
    estimateRequest(request,policy,model.context?.contextWindow,Date.now())
    yield* next()
  }
}
export default ApiDrivers
