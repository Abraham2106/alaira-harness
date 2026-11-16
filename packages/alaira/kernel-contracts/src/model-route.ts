import { randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { brandString } from '@deepseek-ai/dsh-brand'
import { BlockAssembler,isAgentLoopRequest,markAgentLoopRequest } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmRuntime, LlmModelInfo, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'
import { timeoutOf } from '@deepseek-ai/dsh-timeout'
import { DriverError } from './error.ts'
import type { DriverAuditRecord,DriverAuditSink,DriverMetadata,DriverModelIdentity,DriverRunId,ModelDriver } from './types.ts'

/** Route-bound model protocol over the existing LLM owner; transport and native resources remain provider-owned. */
export class RoutedModelDriver implements ModelDriver {
  private readonly active=new Map<AbortController,AsyncGenerator<StreamChunk,void>>()
  private closing:Promise<void>|undefined
  constructor(
    readonly metadata:DriverMetadata<'model'>,
    private readonly provider:string,
    private readonly llm:Pick<LlmRuntime,'listModels'|'resolveModelInfo'|'stream'>,
    private readonly close:()=>Promise<void>=async()=>{},
    private readonly audit?:DriverAuditSink,
    private readonly identityResolver?:(provider:string,model:string,signal?:AbortSignal)=>Promise<DriverModelIdentity|undefined>,
  ){}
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
  async resolveNativeModelIdentity(provider:string,model:string,signal?:AbortSignal):Promise<DriverModelIdentity|undefined>{
    this.route(provider)
    if(signal?.aborted)throw DriverError.fromSignal(signal)
    const identity=await this.identityResolver?.(provider,model,signal)
    this.route(provider)
    if(signal?.aborted)throw DriverError.fromSignal(signal)
    return identity
  }
  stream(request:GenerateOptions):AsyncIterable<StreamChunk>{
    this.route(request.provider)
    const controller=new AbortController()
    const iterator=this.run(request,controller,()=>{this.active.set(controller,iterator)})
    return iterator
  }
  private route(provider:string):void{
    if(this.closing)throw new DriverError('Model driver is closed','UNAVAILABLE')
    if(provider!==this.provider)throw new DriverError('Request does not match this Model driver route','INVALID_REQUEST')
  }
  private async *run(request:GenerateOptions,controller:AbortController,register:()=>void):AsyncGenerator<StreamChunk,void>{
    const signal=request.signal?AbortSignal.any([request.signal,controller.signal]):controller.signal
    const forwarded={ ...request,signal }
    if(isAgentLoopRequest(request))markAgentLoopRequest(forwarded)
    if(Object.isFrozen(request))Object.freeze(forwarded)
    const started=performance.now(),assembler=new BlockAssembler()
    let phase:DriverAuditRecord['phase']='completed',committed=false
    try{
      this.route(request.provider)
      signal.throwIfAborted()
      register()
      committed=!!this.audit
      for await(const chunk of this.llm.stream(forwarded)){
        if(signal.aborted)throw DriverError.fromSignal(signal)
        assembler.push(chunk)
        yield chunk
      }
    }catch(error){
      if(committed&&signal.aborted)phase=timeoutOf(signal,DriverError.deadlineCode)?'timeout':'cancelled'
      else if(committed)phase='failed'
      if(signal.aborted)throw DriverError.fromSignal(signal)
      throw error
    }finally{
      controller.abort()
      this.active.delete(controller)
      const record=this.record(phase,request,assembler,started)
      if(committed&&this.audit&&record)await this.audit.append(record)
    }
  }
  private record(phase:DriverAuditRecord['phase'],request:GenerateOptions,assembler:BlockAssembler,started:number):DriverAuditRecord|undefined{
    const sessionId=this.audit?.envelope?.sessionId??request.sessionId
    if(!sessionId)return undefined
    const latencyMs=Math.max(0,Math.round(performance.now()-started)),usage=assembler.usage
    const base:DriverAuditRecord={
      runId:this.audit?.envelope?.runId??brandString<DriverRunId>(randomUUID()),
      sessionId,driverId:this.metadata.id,origin:this.audit?.envelope?.origin??'local',phase,at:new Date().toISOString(),
      native:{ engine:this.metadata.implementation.name,version:this.metadata.implementation.version },
    }
    if(!usage)return base
    return { ...base,usage:{ inputTokens:Math.max(0,usage.inputTokens),outputTokens:Math.max(0,usage.outputTokens),latencyMs } }
  }
  dispose():Promise<void>{
    return this.closing??=Promise.resolve().then(async()=>{
      const active=[...this.active]
      for(const [controller] of active)controller.abort()
      const results=await Promise.allSettled(active.map(async([,iterator])=>{await iterator.return()}))
      this.active.clear()
      const failures=results.filter(result=>result.status==='rejected').map((result):unknown=>result.reason)
      if(failures.length)throw new AggregateError(failures,'Model driver cleanup failed')
      await this.close()
    })
  }
}
