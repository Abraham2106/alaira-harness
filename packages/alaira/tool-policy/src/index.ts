/** Host-authored session admission and monotonic tool authorization over existing runtime hooks. */
import { createHash,randomUUID } from 'node:crypto'
import { Context,Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AuditActorId,AuditOperationId,AuditFact } from '@deepseek-ai/dsh-alaira-audit'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { ToolExecution,PreToolDecision } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-user-approval'

type Effect='read-only'|'workspace-write'|'network'|'process'|'admin'
interface Config { revision:string;classes:Record<string,Effect> }
interface Binding { actor:AuditActorId;origin:AuditFact['origin'] }
interface Permit { binding:Binding;operation:AuditOperationId;argumentsDigest:string }
const EffectSchema:z<Effect>=z.union(['read-only','workspace-write','network','process','admin'])

declare module '@deepseek-ai/cordis' { interface Context { alairaToolPolicy:ToolPolicy } }

/** No unbound session inherits local authority; the registry guard is final after extensible approval policy. */
export class ToolPolicy extends Service {
  static inject=['tools','alairaAudit','approval']
  static Config:z<Config>=z.object({ revision:z.string().required(),classes:z.dict(EffectSchema).required() })
  private readonly bindings=new Map<SessionId,Binding>()
  private readonly permits=new Map<symbol,Permit>()
  private readonly ready:Promise<void>
  private healthy=true

  constructor(private readonly owner:Context,private readonly config:Config){
    super(owner,'alairaToolPolicy')
    if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/.test(config.revision))throw new Error('Invalid tool-policy revision')
    this.ready=this.restore()
    owner.effect(async()=>{await this.ready;return()=>{this.healthy=false;this.permits.clear();this.bindings.clear()}})
    owner.on('api-session/admit-prompt',async(sessionId,invocation,next)=>{
      await this.ready
      if(!invocation||invocation.peer.signal.aborted||invocation.signal.aborted)throw new Error('Authenticated host admission is required')
      // Non-owner admission needs the separately validated RC transport; absence never becomes local.
      if(invocation.peer.principal.kind!=='owner')throw new Error('Remote admission is not enabled until its transport policy is available')
      await this.bind(sessionId,{ actor:brandString<AuditActorId>('host-owner'),origin:'local' })
      await next()
    })
    owner.on('tools/pre-execute',(execution,next)=>this.preflight(execution,next))
    owner.effect(()=>owner.tools.guard(execution=>this.denial(execution)))
    owner.on('tools/execute',async(execution,next)=>{
      const permit=this.permits.get(execution.token)
      if(!permit)throw new Error('Missing audited tool authorization')
      try{
        let result
        try{result=await next()}
        catch(error){
          try{await this.record(execution,permit,'outcome','failure')}
          catch(auditError){throw new AggregateError([error,auditError],'Tool failure and audit failure')}
          throw error
        }
        await this.record(execution,permit,'outcome',result.isError?'failure':'success')
        return result
      }finally{this.permits.delete(execution.token)}
    })
    owner.on('tools/result',(execution)=>{this.permits.delete(execution.token)})
  }

  private async restore():Promise<void>{
    for(const record of await this.owner.alairaAudit.read()){
      const fact=record.fact
      if(fact.action!=='session-admission'||fact.phase!=='decision'||fact.result!=='allow'||!fact.session)continue
      const previous=this.bindings.get(fact.session)
      if(previous&&(previous.actor!==fact.actor||previous.origin!==fact.origin))throw new Error('Conflicting retained session admission')
      this.bindings.set(fact.session,{ actor:fact.actor,origin:fact.origin })
    }
  }

  private async bind(session:SessionId,binding:Binding):Promise<void>{
    if(!this.healthy)throw new Error('Tool policy audit is unavailable')
    const previous=this.bindings.get(session)
    if(previous){
      if(previous.actor!==binding.actor||previous.origin!==binding.origin)throw new Error('Session authority cannot be replaced implicitly')
      return
    }
    await this.owner.alairaAudit.append({
      ...binding,session,operation:brandString<AuditOperationId>(randomUUID()),action:'session-admission',
      policy:this.config.revision,phase:'decision',result:'allow',
    })
    this.bindings.set(session,binding)
  }

  private async preflight(exec:ToolExecution,next:()=>Promise<PreToolDecision>):Promise<PreToolDecision>{
    await this.ready
    if(!this.healthy)return { kind:'deny',reason:'Audit is unavailable' }
    const binding=exec.agent?this.bindings.get(exec.agent.session.id):undefined
    if(!binding){
      return this.reject(exec,{
        binding:{ actor:brandString<AuditActorId>('unbound'),origin:'unknown' },
        operation:brandString<AuditOperationId>(randomUUID()),argumentsDigest:this.argumentsDigest(exec),
      },'The session has no host-authenticated admission')
    }
    const permit:Permit={ binding,operation:brandString<AuditOperationId>(randomUUID()),argumentsDigest:this.argumentsDigest(exec) }
    const effect=Object.hasOwn(this.config.classes,exec.name)?this.config.classes[exec.name]:undefined
    if(!effect)return this.reject(exec,permit,'Tool has no configured effect classification')
    if(binding.origin!=='local'){
      return this.reject(exec,permit,'Non-local tool execution requires an independently validated admission and confinement policy')
    }
    let decision=await next()
    await this.record(exec,permit,'decision',decision.kind==='allow'?'allow':decision.kind==='ask'?'ask':decision.kind==='cancel'?'cancelled':'deny')
    if(decision.kind==='ask'){
      const agent=exec.agent
      if(!agent)return { kind:'deny',reason:'Approval requires an admitted agent' }
      const outcome=await this.owner.approval.request({
        agent,toolName:exec.name,callId:exec.callId,signal:exec.signal,...(decision.reason?{ reason:decision.reason }:{}),
      })
      await this.record(exec,permit,'approval',outcome==='allowed-once'?'allow':outcome==='cancelled'?'cancelled':'deny')
      decision=outcome==='allowed-once'?{ kind:'allow' }:outcome==='cancelled'?{ kind:'cancel' }:{ kind:'deny',reason:'Tool approval was not granted' }
    }
    if(decision.kind==='allow')this.permits.set(exec.token,permit)
    else await this.record(exec,permit,'outcome',decision.kind==='cancel'?'cancelled':'deny')
    return decision
  }

  private denial(exec:Readonly<ToolExecution>):string|undefined{
    const permit=this.permits.get(exec.token),session=exec.agent?.session
    if(!this.healthy||!permit||!session)return 'Missing audited tool authorization'
    const current=this.bindings.get(session.id)
    if(!current||current.actor!==permit.binding.actor||current.origin!==permit.binding.origin
      ||permit.argumentsDigest!==this.argumentsDigest(exec))return 'Tool authority changed after approval'
    return undefined
  }

  private async reject(exec:ToolExecution,permit:Permit,reason:string):Promise<PreToolDecision>{
    await this.record(exec,permit,'decision','deny')
    await this.record(exec,permit,'outcome','deny')
    return { kind:'deny',reason }
  }

  private argumentsDigest(exec:Readonly<ToolExecution>):string{
    return createHash('sha256').update(JSON.stringify({ name:exec.name,arguments:exec.arguments })).digest('hex')
  }

  private async record(exec:ToolExecution,permit:Permit,phase:AuditFact['phase'],result:AuditFact['result']):Promise<void>{
    try{
      await this.owner.alairaAudit.append({
        ...permit.binding,operation:permit.operation,...(exec.agent?{ session:exec.agent.session.id }:{}),
        action:exec.name,policy:this.config.revision,phase,result,
      })
    }catch(error){this.healthy=false;throw error}
  }
}
export default ToolPolicy
