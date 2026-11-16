/** Host-mediated model evaluations borrow a driver; candidate tools run only in the pinned CPU runner. */
import { randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { brandString } from '@deepseek-ai/dsh-brand'
import { BlockAssembler,createToolResultMessage } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions,ToolSchema } from '@deepseek-ai/dsh-llm'
import type { ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { ModelTokenMeter, type ModelTokenCost } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { Audit,AuditActorId,AuditOperationId,AuditFact } from '@deepseek-ai/dsh-alaira-audit'
import { evaluateTaskInVerifierChild } from './verifier-child-runner.ts'
import { evaluatorRuntimeDigest } from './runtime-identity.ts'
import { hashValue } from './canonical.ts'
import { EvaluationFiles,fileTools } from './evaluation-files.ts'
import type { DockerEvaluationRunner } from './isolation.ts'
import type { EvaluationRuns } from './runs.ts'
import type { GitSnapshotter } from './git-snapshot.ts'
import type { TaskDefinition,TaskResult } from './types.ts'

/** Ephemeral host authority; never read from a model response or restored from the audit log. */
export interface ModelEvaluationAuthority {
  readonly actor:AuditActorId
  readonly policy:string
  readonly signal:AbortSignal
  /** Synchronous host check, repeated after committing each decision and before dispatch. */
  alive():boolean
}
/** Verifier output remains a synthetic data check; this receipt alone does not certify a native baseline. */
export interface ModelEvaluationResult {
  readonly cost:ModelTokenCost
  readonly verification:TaskResult
  readonly driver:ModelDriver['metadata']
  readonly steps:number
  readonly runIds:readonly string[]
  readonly latencyMs:number
  readonly usage?:{ readonly inputTokens:number; readonly outputTokens:number }
}

const scriptTool:ToolSchema={
  name:'run_isolated',description:'Run a shell script in a disposable CPU container. No network, host files or GPU. Each call starts with an empty workspace.',
  parameters:{ type:'object',properties:{ script:{ type:'string',maxLength:65536 } },required:['script'],additionalProperties:false },
}

/** Snapshot-bound userland tool admitted by the host overlay; invoke stays off the Docker runner. */
export interface EvaluationUserlandTool {
  readonly name:string
  readonly digest:string
  readonly effect:'read-only'|'workspace-write'
  readonly schema:ToolSchema
  invoke(args:unknown):Promise<{ readonly isError:boolean; readonly value:unknown }>
}

export interface ModelEvaluateOptions {
  readonly userlandTools?:readonly EvaluationUserlandTool[]
}

/** Failed evaluation retains consumed tokens; the cause and cleanup failure still propagate. */
export class ModelEvaluationError extends Error {
  constructor(cause:unknown,readonly cost:ModelTokenCost){
    super(cause instanceof Error?cause.message:'Model evaluation failed',{ cause })
    this.name='ModelEvaluationError'
  }
}

/** Explicit opt-in host executor; never registers session admission, host tools or a public RPC. */
export class ModelTaskEvaluator {
  private healthy=true
  /** @returns Digest of evaluator runtime bytes and the selected execution backends. */
  fingerprint():string{
    return hashValue({ runtime:evaluatorRuntimeDigest(),docker:this.runner.executionIdentity,git:this.git?.executionIdentity??null })
  }
  constructor(
    private readonly audit:Pick<Audit,'append'>,private readonly runs:EvaluationRuns,
    private readonly runner:DockerEvaluationRunner,private readonly git?:GitSnapshotter,
  ){}

  /** Evaluate text, file or Git data with at most eight model steps/tools and 1 MiB of serialized traffic.
   * @param task Host-selected immutable revision. Git requires an explicit host snapshotter; missing Git is unsupported before dispatch.
   * @param driver Borrowed admitted model driver; its native residency and disposal remain with its owner.
   * @param request Host-selected route, prompt and generation settings; supplied tool declarations are replaced.
   * @param authority Host-owned revocable authority. No default or owner-session fallback exists.
   * @returns Verifier result and CPU run identities, without storing prompts, scripts or output bodies.
   * Denied or invalid tool calls are audited as decision deny and returned as tool errors; the tool is not dispatched.
   * @throws On unavailable audit, cancellation, queue contention or model failure.
   * A non-cooperative driver remains awaited; a timeout is not proof that its native work stopped.
   */
  async evaluate(
    task:TaskDefinition,driver:ModelDriver,request:GenerateOptions,authority:ModelEvaluationAuthority,
    options?:ModelEvaluateOptions,
  ):Promise<ModelEvaluationResult>{
    const tokenMeter=new ModelTokenMeter()
    try{return await this.evaluateMeasured(task,driver,request,authority,tokenMeter,options)}
    catch(error){throw new ModelEvaluationError(error,tokenMeter.snapshot())}
  }

  private async evaluateMeasured(
    task:TaskDefinition,driver:ModelDriver,request:GenerateOptions,authority:ModelEvaluationAuthority,tokenMeter:ModelTokenMeter,
    evaluateOptions?:ModelEvaluateOptions,
  ):Promise<ModelEvaluationResult>{
    if(!['text','files','git-snapshot'].includes(task.manifest.modality)||task.unsupportedReason!==null){
      throw new Error('Model evaluation task is unsupported')
    }
    authority.signal.throwIfAborted()
    if(!this.healthy||!authority.alive())throw new Error('Evaluation authority or audit is unavailable')
    if(task.manifest.modality==='git-snapshot'&&(!this.git||!await this.git.available(authority.signal))){
      return { cost:tokenMeter.snapshot(),verification:await evaluateTaskInVerifierChild({ ...task,unsupportedReason:'runtime:git-unavailable' },{}),
        driver:structuredClone(driver.metadata),steps:0,runIds:[],latencyMs:0 }
    }
    const controller=new AbortController(),deadline=AbortSignal.timeout(120000)
    const signal=AbortSignal.any([authority.signal,request.signal??new AbortController().signal,deadline,controller.signal])
    const messages=structuredClone(request.messages),runIds:string[]=[]
    if(task.manifest.input.instructions!==undefined){
      messages.push({ role:'user',content:[{ type:'text',text:task.manifest.input.instructions }] })
    }
    const workspaceSession=task.manifest.modality!=='text'
      ?await this.runner.openSession(task.manifest.input.fixtures,signal):undefined
    const workspace=workspaceSession?new EvaluationFiles(task,workspaceSession,signal):undefined
    const userlandTools:EvaluationUserlandTool[]=[]
    for(const tool of evaluateOptions?.userlandTools??[]){
      if(tool.effect==='workspace-write'&&!workspace)continue
      userlandTools.push(tool)
    }
    const userlandByName=new Map(userlandTools.map(tool=>[tool.name,tool]))
    const declaredTools:ToolSchema[]=workspace?[...fileTools]:[scriptTool]
    for(const tool of userlandTools){
      if(declaredTools.some(entry=>entry.name===tool.schema.name))throw new Error('Evaluation userland tool collides with a kernel tool')
      declaredTools.push(tool.schema)
    }
    let bytes=0,toolCalls=0,latencyMs=0,usage:ModelEvaluationResult['usage']
    const accumulateUsage=(next:NonNullable<ModelEvaluationResult['usage']>)=>{
      if(!usage)usage={ inputTokens:next.inputTokens,outputTokens:next.outputTokens }
      else usage={ inputTokens:usage.inputTokens+next.inputTokens,outputTokens:usage.outputTokens+next.outputTokens }
    }
    const check=()=>{
      signal.throwIfAborted()
      if(!this.healthy||!authority.alive())throw new Error('Evaluation authority or audit is unavailable')
    }
    const bound=(value:unknown)=>{
      bytes+=Buffer.byteLength(JSON.stringify(value))
      if(bytes>1048576)throw new Error('Evaluation traffic limit exceeded')
    }
    const audited=async<T>(action:string,body:()=>Promise<T>,outcome:(value:T)=>AuditFact['result']=()=> 'success'):Promise<T>=>{
      check()
      const fact={ operation:brandString<AuditOperationId>(randomUUID()),actor:authority.actor,
        origin:'evaluation' as const,action,policy:authority.policy,...(request.sessionId?{ session:request.sessionId }:{}) }
      const append=async(phase:AuditFact['phase'],result:AuditFact['result'])=>{
        try{await this.audit.append({ ...fact,phase,result })}catch(error){this.healthy=false;throw error}
      }
      await append('decision','allow')
      try{check();const result=await body();await append('outcome',outcome(result));return result}
      catch(error){await append('outcome',signal.aborted?'cancelled':'unavailable');throw error}
    }
    const finish=(steps:number,verification:TaskResult):ModelEvaluationResult=>{
      const cost=tokenMeter.snapshot()
      const base={ cost,verification,driver:structuredClone(driver.metadata),steps,runIds:Object.freeze([...runIds]),latencyMs }
      return !cost.complete||usage===undefined?base:{ ...base,usage }
    }
    try{
      check()
      for(let steps=1;steps<=8;steps++){
        const options={ ...structuredClone({ ...request,signal:undefined }),messages:structuredClone(messages),
          tools:structuredClone(declaredTools),signal }
        bound({ ...options,signal:undefined })
        const assembled=await audited('evaluation-model',async()=>{
          const output=new BlockAssembler()
          const started=performance.now()
          let terminal=false
          for await(const chunk of tokenMeter.stream(driver,options)){
            check();bound(chunk)
            if(terminal)throw new Error('Model emitted data after its terminal chunk')
            terminal=chunk.type==='finish'
            output.push(chunk)
          }
          latencyMs+=Math.round(performance.now()-started)
          if(!terminal||!['stop','max-tokens','tool-calls'].includes(output.finish.kind))throw new Error('Model evaluation did not finish successfully')
          if(output.usage){
            const { inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens } = output.usage
            accumulateUsage({ inputTokens:inputTokens+(cacheReadTokens??0)+(cacheWriteTokens??0), outputTokens })
          }
          return output
        })
        const blocks=assembled.blocks(),calls=blocks.filter(block=>block.type==='tool-call')
        if(calls.length===0){
          if(assembled.finish.kind==='tool-calls')throw new Error('Model requested tools without complete calls')
          const text=blocks.filter(block=>block.type==='text').map(block=>block.text).join('')
          const files=workspace?await workspace.artifact():undefined
          const git=task.manifest.modality==='git-snapshot'?this.git:undefined
          const artifact=git&&files?{ git:await audited('evaluation-git-snapshot',()=>git.capture(
            task.manifest.input.fixtures,files.files,task.manifest.limits,signal,
          )) }:files??{ text }
          const verification=await evaluateTaskInVerifierChild(task,artifact,{ signal })
          check()
          return finish(steps,verification)
        }
        if(assembled.finish.kind!=='tool-calls')throw new Error('Tool calls require an explicit tool terminal')
        if(toolCalls+calls.length>8||new Set(calls.map(call=>call.id)).size!==calls.length)throw new Error('Evaluation tool limit or duplicate call identity')
        messages.push(assembled.message({ provider:request.provider,model:request.model }))
        for(const call of calls){
          toolCalls++
          let script:string|undefined,fileCall:ReturnType<EvaluationFiles['prepare']>|undefined
          let userland:EvaluationUserlandTool|undefined
          try{
            check()
            const args:unknown=JSON.parse(call.arguments)
            userland=userlandByName.get(call.name)
            if(userland){
              if(typeof userland.digest!=='string'||userland.digest.length!==64)throw new Error('Evaluation userland tool digest is required')
              if(userland.effect==='workspace-write'&&!workspace)throw new Error('Evaluation tool is not allowed')
            }else if(workspace)fileCall=workspace.prepare(call.name,args)
            else{
              if(call.name!==scriptTool.name)throw new Error('Evaluation tool is not allowed')
              if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==1||!('script'in args)
                ||typeof args.script!=='string'||Buffer.byteLength(args.script)>65536)throw new Error('Invalid isolated script arguments')
              script=args.script
            }
          }catch{
            try{await this.audit.append({ operation:brandString<AuditOperationId>(randomUUID()),actor:authority.actor,origin:'evaluation',
              action:'evaluation-tool',policy:authority.policy,phase:'decision',result:'deny' })}catch(auditError){this.healthy=false;throw auditError}
            const denied=createToolResultMessage({ callId:call.id,isError:true,content:[{ type:'text',text:'{"status":"denied"}' }] })
            bound(denied);messages.push(denied)
            continue
          }
          let value:unknown,isError:boolean
          if(userland){
            const invoked=userland
            const parsed:unknown=JSON.parse(call.arguments)
            const observed=await audited('evaluation-userland-tool',()=>invoked.invoke(parsed),reply=>reply.isError?'failure':'success')
            if(invoked.effect==='workspace-write'){
              if(observed.isError){ value=observed.value;isError=true }
              else{
                if(!workspace)throw new Error('Evaluation tool is not allowed')
                let writeCall:ReturnType<EvaluationFiles['prepareUserlandWrites']>
                try{writeCall=workspace.prepareUserlandWrites(observed.value)}
                catch{
                  try{await this.audit.append({ operation:brandString<AuditOperationId>(randomUUID()),actor:authority.actor,origin:'evaluation',
                    action:'evaluation-tool',policy:authority.policy,phase:'decision',result:'deny' })}catch(auditError){this.healthy=false;throw auditError}
                  const denied=createToolResultMessage({ callId:call.id,isError:true,content:[{ type:'text',text:'{"status":"denied"}' }] })
                  bound(denied);messages.push(denied)
                  continue
                }
                const committed=await audited(writeCall.action,writeCall.body,reply=>reply.isError?'failure':'success')
                value=committed.value;isError=committed.isError
              }
            }else{ value=observed.value;isError=observed.isError }
          }else if(fileCall){
            const { action,body }=fileCall
            const observed=await audited(action,body,reply=>reply.isError?'failure':'success')
            value=observed.value;isError=observed.isError
          }else{
            const input=script
            if(input===undefined)throw new Error('Evaluation script was not validated')
            const observed=await audited('evaluation-tool',async()=>{
              const queued=this.runs.enqueue(task.manifest.id+'@'+task.manifest.version,input,'background')
              runIds.push(queued.id)
              const lease=this.runs.claim(queued.id)
              if(!lease){this.runs.cancelQueued(queued.id);throw new Error('Evaluation CPU queue is busy; undispatched intent cancelled')}
              const result=await this.runs.execute(lease,input,this.runner,signal)
              if(!result.cleanupConfirmed||result.status==='quarantined')throw new Error('Evaluation native cleanup requires reconciliation')
              return result
            },result=>result.status==='completed'?'success':result.status==='cancelled'?'cancelled':result.status==='failed'?'failure':'unavailable')
            value={ status:observed.status,exitCode:observed.exitCode,stdout:observed.stdout };isError=observed.status!=='completed'
          }
          const result=createToolResultMessage({ callId:call.id,isError,content:[{ type:'text',text:JSON.stringify(value) }] })
          bound(result);messages.push(result)
        }
      }
      throw new Error('Evaluation step limit exceeded')
    }finally{
      controller.abort()
      if(workspaceSession){
        const closed=await workspaceSession.close()
        if(!closed.cleanupConfirmed)throw new Error('Evaluation workspace cleanup requires reconciliation'+(closed.container?': '+closed.container:''))
      }
    }
  }
}
