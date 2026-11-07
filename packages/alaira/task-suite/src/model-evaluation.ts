/** Host-mediated model evaluations borrow a driver; candidate tools run only in the pinned CPU runner. */
import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import { BlockAssembler,createToolResultMessage } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions,ToolSchema } from '@deepseek-ai/dsh-llm'
import type { ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { Audit,AuditActorId,AuditOperationId,AuditFact } from '@deepseek-ai/dsh-alaira-audit'
import { evaluateTask } from './runner.ts'
import { EvaluationFiles,fileTools } from './evaluation-files.ts'
import type { DockerEvaluationRunner } from './isolation.ts'
import type { EvaluationRuns } from './runs.ts'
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
  readonly verification:TaskResult
  readonly driver:ModelDriver['metadata']
  readonly steps:number
  readonly runIds:readonly string[]
}

const scriptTool:ToolSchema={
  name:'run_isolated',description:'Run a shell script in a disposable CPU container. No network, host files or GPU. Each call starts with an empty workspace.',
  parameters:{ type:'object',properties:{ script:{ type:'string',maxLength:65536 } },required:['script'],additionalProperties:false },
}

/** Explicit opt-in host executor; never registers session admission, host tools or a public RPC. */
export class ModelTaskEvaluator {
  private healthy=true
  constructor(private readonly audit:Pick<Audit,'append'>,private readonly runs:EvaluationRuns,private readonly runner:DockerEvaluationRunner){}

  /** Evaluate text or file data with at most eight model steps/tools and 1 MiB of serialized traffic.
   * @param task Host-selected immutable revision; Git/unknown modalities are unsupported without dispatch.
   * @param driver Borrowed admitted model driver; its native residency and disposal remain with its owner.
   * @param request Host-selected route, prompt and generation settings; supplied tool declarations are replaced.
   * @param authority Host-owned revocable authority. No default or owner-session fallback exists.
   * @returns Verifier result and CPU run identities, without storing prompts, scripts or output bodies.
   * @throws On denied tools, invalid calls, unavailable audit, cancellation, queue contention or model failure.
   * A non-cooperative driver remains awaited; a timeout is not proof that its native work stopped.
   */
  async evaluate(
    task:TaskDefinition,driver:ModelDriver,request:GenerateOptions,authority:ModelEvaluationAuthority,
  ):Promise<ModelEvaluationResult>{
    if(!['text','files'].includes(task.manifest.modality)||task.unsupportedReason!==null){
      throw new Error('Model evaluation currently supports text and file tasks only')
    }
    if(driver.metadata.kind!=='model'||driver.metadata.apiVersion!==1)throw new Error('Unsupported model driver')
    const controller=new AbortController(),deadline=AbortSignal.timeout(120000)
    const signal=AbortSignal.any([authority.signal,request.signal??new AbortController().signal,deadline,controller.signal])
    const messages=structuredClone(request.messages),runIds:string[]=[]
    const workspace=task.manifest.modality==='files'?new EvaluationFiles(task):undefined
    let bytes=0,toolCalls=0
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
    try{
      check()
      for(let steps=1;steps<=8;steps++){
        const options={ ...structuredClone({ ...request,signal:undefined }),messages:structuredClone(messages),
          tools:structuredClone(workspace?[...fileTools]:[scriptTool]),signal }
        bound({ ...options,signal:undefined })
        const assembled=await audited('evaluation-model',async()=>{
          const output=new BlockAssembler()
          let terminal=false
          for await(const chunk of driver.stream(options)){
            check();bound(chunk)
            if(terminal)throw new Error('Model emitted data after its terminal chunk')
            terminal=chunk.type==='finish'
            output.push(chunk)
          }
          if(!terminal||!['stop','max-tokens','tool-calls'].includes(output.finish.kind))throw new Error('Model evaluation did not finish successfully')
          return output
        })
        const blocks=assembled.blocks(),calls=blocks.filter(block=>block.type==='tool-call')
        if(calls.length===0){
          if(assembled.finish?.kind==='tool-calls')throw new Error('Model requested tools without complete calls')
          const text=blocks.filter(block=>block.type==='text').map(block=>block.text).join('')
          return { verification:await evaluateTask(task,workspace?.artifact()??{ text }),driver:structuredClone(driver.metadata),steps,
            runIds:Object.freeze([...runIds]) }
        }
        if(assembled.finish?.kind!=='tool-calls')throw new Error('Tool calls require an explicit tool terminal')
        if(toolCalls+calls.length>8||new Set(calls.map(call=>call.id)).size!==calls.length)throw new Error('Evaluation tool limit or duplicate call identity')
        messages.push(assembled.message({ provider:request.provider,model:request.model }))
        for(const call of calls){
          toolCalls++
          let script:string|undefined,fileCall:ReturnType<EvaluationFiles['prepare']>|undefined
          try{
            check()
            const args:unknown=JSON.parse(call.arguments)
            if(workspace)fileCall=workspace.prepare(call.name,args)
            else{
              if(call.name!==scriptTool.name)throw new Error('Evaluation tool is not allowed')
              if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==1||!('script'in args)
                ||typeof args.script!=='string'||Buffer.byteLength(args.script)>65536)throw new Error('Invalid isolated script arguments')
              script=args.script
            }
          }catch{
            try{await this.audit.append({ operation:brandString<AuditOperationId>(randomUUID()),actor:authority.actor,origin:'evaluation',
              action:'evaluation-tool',policy:authority.policy,phase:'decision',result:'deny' })}catch(auditError){this.healthy=false;throw auditError}
            throw new Error('Evaluation tool denied or arguments invalid')
          }
          let value:unknown,isError:boolean
          if(fileCall){
            const { action,body }=fileCall
            const observed=await audited(action,()=>Promise.resolve(body()),reply=>reply.isError?'failure':'success')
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
    }finally{controller.abort()}
  }
}
