/** Optional API driver publication and per-request estimated cost admission over existing providers. */
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { DriverId } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { DriverError } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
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
const Schema:z<ApiDriversConfig>=z.object({
  providers:z.array(z.string()).default(['openrouter','deepseek-official']),
  policies:z.dict(z.dict(Policy)).default({}),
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
  static Config:z<ApiDriversConfig>=z.transform(Schema,validateConfig,true).default({})
  private readonly providers:Set<string>
  private readonly policies:Map<string,Map<string,RequestPolicy>>

  constructor(private readonly owner:Context,config:ApiDriversConfig){
    super(owner,'alairaApiDrivers')
    this.providers=new Set(config.providers)
    this.policies=new Map(Object.entries(config.policies).map(([provider,models])=>{
      return [provider,new Map(Object.entries(models).map(([model,policy])=>{
        return [model,structuredClone(policy)]
      }))]
    }))
    for(const provider of this.providers){
      const driver=new ApiModelDriver({
        apiVersion:1,id:brandString<DriverId>(`api:${provider}`),kind:'model',tools:'declarative',
        implementation:{ name:'harness-api-route-bridge',version:'1' },
      },provider,owner.llm)
      owner.effect(()=>owner.alairaDrivers.registerModel(driver))
    }
    owner.on('llm/stream',(request,next)=>this.guard(request,next))
  }

  /** Inspect declarations without resolving credentials, loading catalogs or making network requests.
   * @returns Protected routes, registration facts and the count of explicitly configured model tariffs.
   */
  status():{ provider:string;adapterRegistered:boolean;configuredModels:number }[]{
    const registered=new Set(this.owner.llm.listProviders().map(provider=>provider.id))
    return [...this.providers].map(provider=>({
      provider,adapterRegistered:registered.has(provider),configuredModels:this.policies.get(provider)?.size??0,
    }))
  }

  private async *guard(request:GenerateOptions,next:()=>AsyncIterable<StreamChunk>):AsyncIterable<StreamChunk>{
    if(!this.providers.has(request.provider)){yield* next();return}
    const policy=this.policies.get(request.provider)?.get(request.model)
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
