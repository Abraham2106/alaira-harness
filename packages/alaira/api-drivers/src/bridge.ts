import { DriverError, type DriverMetadata, type ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { GenerateOptions, LlmRuntime, LlmModelInfo, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'

/** An API route references the existing LLM owner; only this bridge's iterators are disposed. */
export class ApiModelDriver implements ModelDriver {
  private readonly active=new Map<AbortController,AsyncGenerator<StreamChunk,void>>()
  private closing:Promise<void>|undefined
  constructor(readonly metadata:DriverMetadata<'model'>,private readonly provider:string,private readonly llm:LlmRuntime){}
  async listModels(provider:string):Promise<readonly LlmModelInfo[]>{
    this.route(provider)
    const models=await this.llm.listModels(provider)
    this.route(provider)
    return models
  }
  async resolveModel(provider:string,model:string,signal?:AbortSignal):Promise<LlmResolvedModelInfo>{
    this.route(provider)
    if(signal?.aborted)throw DriverError.fromSignal(signal)
    const info=await this.llm.resolveModelInfo(provider,model,signal)
    this.route(provider)
    if(signal?.aborted)throw DriverError.fromSignal(signal)
    return info
  }
  stream(request:GenerateOptions):AsyncIterable<StreamChunk>{
    this.route(request.provider)
    const controller=new AbortController()
    const iterator=this.run(request,controller,()=>{this.active.set(controller,iterator)})
    return iterator
  }
  private route(provider:string):void{
    if(this.closing)throw new DriverError('API driver is closed','UNAVAILABLE')
    if(provider!==this.provider)throw new DriverError('Request does not match this API driver route','INVALID_REQUEST')
  }
  private async *run(request:GenerateOptions,controller:AbortController,register:()=>void):AsyncGenerator<StreamChunk,void>{
    const signal=request.signal?AbortSignal.any([request.signal,controller.signal]):controller.signal
    const forwarded={ ...request,signal }
    if(Object.isFrozen(request))Object.freeze(forwarded)
    try{
      this.route(request.provider)
      register()
      for await(const chunk of this.llm.stream(forwarded)){
        if(signal.aborted)throw DriverError.fromSignal(signal)
        yield chunk
      }
    }catch(error){if(signal.aborted)throw DriverError.fromSignal(signal);throw error}
    finally{controller.abort();this.active.delete(controller)}
  }
  dispose():Promise<void>{
    return this.closing??=(async()=>{
      const active=[...this.active]
      for(const [controller] of active)controller.abort()
      const results=await Promise.allSettled(active.map(async([,iterator])=>{await iterator.return()}))
      this.active.clear()
      const failures=results.filter(result=>result.status==='rejected').map((result):unknown=>result.reason)
      if(failures.length)throw new AggregateError(failures,'API driver cleanup failed')
    })()
  }
}
