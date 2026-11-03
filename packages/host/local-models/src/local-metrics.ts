/** Local request timing and read-only memory sampling. No prompt or tool contents are retained. */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { freemem, totalmem } from 'node:os'
import type { NativeGenerationTiming } from './llama-adapter.ts'
import type { ExecutionParameters, ExecutionProfile } from './execution-profiles.ts'
import type { GenerateOptions, StreamChunk, FinishReason, LlmRequestDispatch } from '@deepseek-ai/dsh-llm'

const execute = promisify(execFile)
/** Host-observed request interval, including queueing and prompt processing. */
export interface LocalRequestMetrics {
  provider: string
  model: string
  startedAt: string
  status: 'running' | 'finished' | 'failed' | 'cancelled'
  execution?: { parameters: ExecutionParameters; tools: ExecutionProfile['tools']; profileFingerprint: string }
  nativeTiming?: NativeGenerationTiming
  nativeExecution?: { manifestSha256: string; engineVersion: string; contextWindow: number; device: string }
  dispatch?: Pick<LlmRequestDispatch, 'parameters' | 'tools'>
  finishReason?: FinishReason['kind']
  requestedMaxTokens?: number
  elapsedMs: number
  firstOutputMs: number | null
  outputTokens: number | null
  effectiveTokensPerSecond: number | null
}

/** Bounded request summaries and a coalesced NVIDIA sample; no background timer or model startup. */
export class LocalMetrics {
  private readonly requests=new Map<string,LocalRequestMetrics>()
  private readonly preparations=new Map<string,{ milliseconds:number; preparedAt:string }>()
  private memorySample:{
    expires:number
    value:Promise<{
      sampledAt:string
      ramUsedBytes:number
      ramTotalBytes:number
      harnessRssBytes:number
      gpu:{ name:string; usedBytes:number; totalBytes:number } | null
    }>
  }|undefined
  constructor(private readonly device:string,private readonly policy:{ maxRequests:number; memorySampleMs:number }){}

  /** Retain a bounded measurement only after native residency was confirmed.
   * @param selected Provider and model whose preparation completed.
   * @param milliseconds Host-coordinated preparation, including queue, verification and final state read.
   */
  prepared(selected:{ provider:string;model:string },milliseconds:number):void{
    const key=JSON.stringify([selected.provider,selected.model])
    this.preparations.delete(key);this.preparations.set(key,{ milliseconds,preparedAt:new Date().toISOString() })
    if(this.preparations.size>this.policy.maxRequests){
      const oldest=this.preparations.keys().next().value
      if(oldest!==undefined)this.preparations.delete(oldest)
    }
  }

  /** Read the last successful preparation, including after an explicit Unload.
   * @param selected Current chat selection.
   * @returns Defensive timing record, or null before a matching successful Load in this host process.
   */
  preparation(selected:{ provider:string;model:string }){
    const value=this.preparations.get(JSON.stringify([selected.provider,selected.model]))
    return value?{ ...value }:null
  }

  /** Observe the existing stream without consuming, rewriting or independently generating it.
   * @param options Request identity; absent session identity produces no retained summary.
   * @param stream Existing agent-provider stream, invoked once by its owner.
   * @returns Unmodified chunks, with local timing recorded as they pass.
   */
  async *observe(options:GenerateOptions,stream:AsyncIterable<StreamChunk>):AsyncIterable<StreamChunk>{
    if(!options.sessionId||options.purpose!==undefined){yield* stream;return}
    const key=String(options.sessionId),start=performance.now()
    const row:LocalRequestMetrics={ provider:options.provider,model:options.model,startedAt:new Date().toISOString(),status:'running',...(options.maxTokens===undefined?{}:{ requestedMaxTokens:options.maxTokens }),elapsedMs:0,firstOutputMs:null,outputTokens:null,effectiveTokensPerSecond:null }
    this.requests.delete(key);this.requests.set(key,row)
    if(this.requests.size>this.policy.maxRequests){
      const oldest=this.requests.keys().next().value
      if(oldest!==undefined)this.requests.delete(oldest)
    }
    try{
      for await(const chunk of stream){
        row.elapsedMs=performance.now()-start
        if(row.firstOutputMs===null&&((chunk.type==='text-delta'||chunk.type==='reasoning-delta')&&chunk.text.length>0||chunk.type==='tool-call-delta'&&(chunk.argumentsDelta.length>0||Boolean(chunk.name))))row.firstOutputMs=row.elapsedMs
        if(chunk.type==='usage'&&Number.isSafeInteger(chunk.usage.outputTokens)&&chunk.usage.outputTokens>=0)row.outputTokens=chunk.usage.outputTokens
        if(chunk.type==='finish'){row.finishReason=chunk.reason.kind;row.status=chunk.reason.kind==='aborted'?'cancelled':chunk.reason.kind==='error'?'failed':'finished'}
        yield chunk
      }
    }catch(error){row.status=options.signal?.aborted?'cancelled':'failed';throw error}
    finally{
      row.elapsedMs=performance.now()-start
      if(row.status==='running')row.status=options.signal?.aborted?'cancelled':'failed'
      if(row.status==='finished'&&row.outputTokens!==null&&row.elapsedMs>0)row.effectiveTokensPerSecond=row.outputTokens/(row.elapsedMs/1000)
    }
  }

  /** Attach native decode timings without substituting them for host-observed latency. */
  nativeTiming(options:GenerateOptions,timing:NativeGenerationTiming):void{
    if(!options.sessionId||options.purpose!==undefined)return
    const row=this.requests.get(String(options.sessionId))
    if(row?.status==='running'&&row.provider===options.provider&&row.model===options.model)row.nativeTiming={ ...timing }
  }

  /** Capture the native manifest/runtime/context observed before the request. */
  nativeExecution(options:GenerateOptions,value:NonNullable<LocalRequestMetrics['nativeExecution']>):void{
    if(!options.sessionId||options.purpose!==undefined)return
    const row=this.requests.get(String(options.sessionId))
    if(row?.status==='running'&&row.provider===options.provider&&row.model===options.model)row.nativeExecution={ ...value }
  }

  /** Retain adapter-sent settings only for the matching active conversation request. */
  dispatched(dispatch:LlmRequestDispatch):void{
    if(!dispatch.sessionId||dispatch.purpose!==undefined)return
    const row=this.requests.get(String(dispatch.sessionId))
    if(row?.status==='running'&&row.provider===dispatch.provider&&row.model===dispatch.model)row.dispatch=structuredClone({ parameters:dispatch.parameters,tools:dispatch.tools })
  }

  /** Attach concrete settings immediately before the native request is sent.
   * @param options Request identity owned by the adapter.
   * @param execution Parameters, schema digest and applied profile fingerprint; no content is retained.
   */
  execution(options:GenerateOptions,execution:NonNullable<LocalRequestMetrics['execution']>):void{
    if(!options.sessionId||options.purpose!==undefined)return
    const row=this.requests.get(String(options.sessionId))
    if(row?.status==='running'&&row.provider===options.provider&&row.model===options.model)row.execution=structuredClone(execution)
  }

  /** Read the latest request only if it belongs to the chat's currently selected model.
   * @param sessionId Chat identity.
   * @param selection Current provider/model selection.
   * @returns Defensive summary or null before a matching request has run.
   */
  request(sessionId:string,selection:{ provider:string;model:string }):LocalRequestMetrics|null{
    const row=this.requests.get(sessionId)
    return row&&row.provider===selection.provider&&row.model===selection.model?structuredClone(row):null
  }

  /** Sample host memory and the explicitly selected NVIDIA device; missing instrumentation stays null.
   * @returns Device-wide VRAM, system-wide RAM and Harness RSS with a timestamp. Never model-specific allocation.
   */
  memory(){
    if(this.memorySample&&this.memorySample.expires>Date.now())return this.memorySample.value
    const value=(async()=>{
      let gpu:{ name:string;usedBytes:number;totalBytes:number }|null=null
      try{
        const { stdout }=await execute('nvidia-smi',['--query-gpu=name,memory.used,memory.total','--format=csv,noheader,nounits'],{ timeout:5000,windowsHide:true })
        for(const line of stdout.trim().split('\n')){
          const parts=line.split(','),total=Number(parts.pop()?.trim()),used=Number(parts.pop()?.trim()),name=parts.join(',').trim()
          if((this.device==='auto'||name===this.device)&&Number.isFinite(total)&&Number.isFinite(used)&&total>0&&used>=0){gpu={ name,usedBytes:used*1024**2,totalBytes:total*1024**2 };break}
        }
      }catch(error){void error/* NVIDIA instrumentation may be absent; null is not zero allocation. */}
      return {
        sampledAt:new Date().toISOString(),
        ramUsedBytes:totalmem()-freemem(),
        ramTotalBytes:totalmem(),
        harnessRssBytes:process.memoryUsage().rss,
        gpu,
      }
    })()
    this.memorySample={ expires:Infinity,value }
    void value.then(
      ()=>{if(this.memorySample?.value===value)this.memorySample.expires=Date.now()+this.policy.memorySampleMs},
      ()=>{if(this.memorySample?.value===value)this.memorySample=undefined},
    )
    return value
  }
}
