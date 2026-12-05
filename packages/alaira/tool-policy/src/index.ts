/** Host-authored session admission and monotonic tool authorization over existing runtime hooks. */
import { createHash,randomUUID } from 'node:crypto'
import { addAbortListener } from 'node:events'
import { Context,Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AuditActorId,AuditOperationId,AuditFact } from '@deepseek-ai/dsh-alaira-audit'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { ToolExecution,PreToolDecision } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-user-approval'
import type { RemoteInvocation } from '@deepseek-ai/dsh-typert-protocol'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { GenerateOptions,StreamChunk } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-subagent'
import { reconcileEvaluationAudit, type EvaluationAuditSnapshot } from './evaluation-audit.ts'

/** Host-owned effect classification; a label never certifies native confinement. */
export type ToolEffect='read-only'|'workspace-write'|'network'|'process'|'admin'
/** Ephemeral authority supplied only by an authenticated host admission provider. */
export interface SessionAuthority {
  /** Opaque authenticated actor; no credential or display name. */
  readonly actor:AuditActorId
  /** Non-local authority never becomes owner authority. */
  readonly origin:'remote'|'evaluation'
  /** Revocation/expiry cancels ongoing tools, approval waits and the bound agent activity. */
  readonly signal:AbortSignal
  /**
   * Synchronous liveness checked by the final monotonic guard; must not perform I/O.
   * @returns whether this authority remains live.
   */
  alive():boolean
  /**
   * Confirm the exact call's permission and enforced confinement; rejection denies.
   * @param execution - schema-validated call with protected host identity.
   * @param effect - configured effect class; not itself proof of confinement.
   * @returns true only while the exact call is permitted and its confinement is effective.
   */
  authorize(execution:Readonly<ToolExecution>,effect:ToolEffect):Promise<boolean>
}
/**
 * Resolve a host-created invocation to scoped authority.
 * @param session - exact session selected by the host controller.
 * @param invocation - authenticated in-process transport invocation.
 * @returns ephemeral authority, or undefined to deny admission.
 */
export type SessionAdmission=(session:SessionId,invocation:RemoteInvocation)=>Promise<SessionAuthority|undefined>
/** In-process access limited to the evaluation admitted by this lease. */
export interface EvaluationPolicyLease {
  /** Read content-free observations while the lease is live. */
  readAudit():Promise<EvaluationAuditSnapshot|undefined>
  /** Revoke this session's executable permission. Safe to call more than once. */
  revoke():void
}

interface Admission { kind:string;resolve:SessionAdmission;lifetime:AbortController }
interface LiveAuthority { source:Admission;value:SessionAuthority }
interface Config {
  /** Owner-assigned policy identity recorded with authorization decisions. */
  revision:string
  /** Exact tool names mapped to effect classes; unclassified calls are denied. */
  classes:Record<string,ToolEffect>
}
interface Binding { actor:AuditActorId;origin:AuditFact['origin'] }
interface Permit { binding:Binding;operation:AuditOperationId;argumentsDigest:string;authority?:LiveAuthority }
const EffectSchema:z<ToolEffect>=z.union(['read-only','workspace-write','network','process','admin'])

declare module '@deepseek-ai/cordis' { interface Context { alairaToolPolicy:ToolPolicy } }

/** No unbound session inherits local authority; the registry guard is final after extensible approval policy. */
export class ToolPolicy extends Service {
  static inject=['tools','alairaAudit','approval']
  static Config:z<Config>=z.object({ revision:z.string().required(),classes:z.dict(EffectSchema).required() })
  private readonly bindings=new Map<SessionId,Binding>()
  private readonly permits=new Map<symbol,Permit>()
  private readonly settled=new WeakSet<object>()
  private readonly ready:Promise<void>
  private readonly admissions=new Map<string,Admission>()
  private readonly authorities=new Map<SessionId,LiveAuthority>()
  private readonly revocations=new Map<SessionId,ReturnType<typeof addAbortListener>>()
  // Admission writes are serialized globally; per-session queues are unnecessary at interactive throughput.
  private admissionTail:Promise<void>=Promise.resolve()
  private healthy=true

  constructor(private readonly owner:Context,private readonly config:Config){
    super(owner,'alairaToolPolicy')
    if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/.test(config.revision))throw new Error('Invalid tool-policy revision')
    this.ready=this.restore()
    owner.effect(async()=>{await this.ready;return()=>{
      this.healthy=false;this.permits.clear();this.bindings.clear()
      for(const entry of this.admissions.values())entry.lifetime.abort()
      this.admissions.clear()
      for(const listener of this.revocations.values())listener[Symbol.dispose]()
      this.revocations.clear();this.authorities.clear()
    }})
    owner.on('api-session/admit-prompt',async(sessionId,invocation,next)=>{
      const admitted=this.admissionTail.then(()=>this.admit(sessionId,invocation))
      this.admissionTail=admitted.catch(()=>{})
      await admitted
      await next()
    })
    owner.on('tools/pre-execute',(execution,next)=>this.preflight(execution,next))
    owner.on('agent/request',async({ agent },next)=>{
      await this.inheritLocal(agent)
      const binding=this.bindings.get(agent.session.id),authority=this.authorities.get(agent.session.id)
      if(!binding&&agent.session.header.origin==='subagent')throw new Error('Delegated session has no authenticated local parent')
      if(binding&&binding.origin!=='local'&&(!authority||!this.alive(authority))){
        throw new Error('Non-local model request authority is unavailable')
      }
      return next()
    })
    owner.inject(['llm'],(ctx)=>{
      ctx.on('llm/stream',(request,next)=>this.auditModel(request,next))
    })
    owner.effect(()=>owner.tools.guard(execution=>this.denial(execution)))
    owner.on('tools/execute',async(execution,next)=>{
      const permit=this.permits.get(execution.token)
      if(!permit)throw new Error('Missing audited tool authorization')
      try{
        const effect=this.config.classes[execution.name]
        if(this.denial(execution)||!effect||!await this.authorized(execution,permit,effect)||this.denial(execution)){
          await this.record(execution,permit,'outcome','deny')
          throw new Error('Tool authority expired or changed before dispatch')
        }
        if(permit.authority)execution.signal=AbortSignal.any([
          execution.signal,permit.authority.value.signal,permit.authority.source.lifetime.signal,
        ])
        let result
        try{result=await next()}
        catch(error){
          try{await this.record(execution,permit,'outcome',execution.signal.aborted?'cancelled':'failure')}
          catch(auditError){throw new AggregateError([error,auditError],'Tool failure and audit failure')}
          throw error
        }
        await this.record(execution,permit,'outcome',execution.signal.aborted?'cancelled':result.isError?'failure':'success')
        return result
      }finally{this.permits.delete(execution.token)}
    })
    owner.on('tools/settled',async(execution,result)=>{
      try{
        if(this.settled.has(execution))return
        await this.ready
        const permit=this.permits.get(execution.token)
        const binding=execution.agent?this.bindings.get(execution.agent.session.id):undefined
        const observation=permit??{
          binding:binding??{ actor:brandString<AuditActorId>('unbound'),origin:'unknown' as const },
          operation:brandString<AuditOperationId>(randomUUID()),argumentsDigest:this.argumentsDigest(execution),
        }
        if(!permit)await this.record(execution,observation,'decision','deny')
        await this.record(execution,observation,'outcome',execution.signal.aborted?'cancelled':permit?result.isError?'failure':'success':'deny')
      }finally{this.permits.delete(execution.token)}
    })
  }

  /**
   * Register one non-owner host admission provider in the calling plugin's fiber.
   * @param kind - exact principal kind; owner and duplicate providers are forbidden.
   * @param resolve - validates transport identity and returns ephemeral scoped authority.
   * @returns disposer withdrawing the provider and invalidating its retained leases.
   */
  registerAdmission(kind:string,resolve:SessionAdmission):()=>void{
    return this.installAdmission(kind,resolve).dispose
  }

  private installAdmission(kind:string,resolve:SessionAdmission):{ entry:Admission;dispose:()=>void }{
    if(kind==='owner'||!kind||this.admissions.has(kind))throw new Error('Invalid or duplicate admission provider')
    const entry:Admission={ kind,resolve,lifetime:new AbortController() }
    const dispose=this.ctx.effect(()=>{
      this.admissions.set(kind,entry)
      return()=>{
        entry.lifetime.abort()
        if(this.admissions.get(kind)===entry)this.admissions.delete(kind)
        for(const [session,authority] of this.authorities)if(authority.source===entry){
          this.authorities.delete(session)
          this.revocations.get(session)?.[Symbol.dispose]()
          this.revocations.delete(session)
        }
      }
    },'tool-policy admission provider')
    const withdraw=()=>{entry.lifetime.abort();void dispose()}
    return { entry,dispose:withdraw }
  }

  /**
   * Admit a fresh evaluation Agent immediately before a trusted local carrier queues input.
   * @param agent - Live Agent obtained from the local registry, not an id received as authority.
   * @param authority - Host-owned evaluation lease; its authorization must enforce exact-call confinement.
   * @returns A scoped audit reader and revocation handle. No RPC, owner grant, or restore path is registered.
   */
  async admitEvaluation(agent:Agent,authority:SessionAuthority):Promise<EvaluationPolicyLease>{
    const session=agent.session.id
    const admit=this.admissionTail.then(async()=>{
      await this.ready
      if(!this.healthy||authority.origin!=='evaluation'||this.bindings.has(session)
        ||this.owner.get('agents')?.get(agent.id)!==agent||agent.session.header.origin==='subagent'){
        throw new Error('Fresh live evaluation Agent is required')
      }
      const { entry,dispose }=this.installAdmission('host-eval-'+randomUUID(),async()=>undefined)
      const live={ source:entry,value:authority }
      try{
        await this.bindAuthority(session,live)
        if(this.owner.get('agents')?.get(agent.id)!==agent)throw new Error('Evaluation Agent was detached during admission')
        return { readAudit:()=>this.readEvaluationAudit(session,authority),revoke:dispose }
      }catch(error){dispose();throw error}
    })
    this.admissionTail=admit.then(()=>{},()=>{})
    return admit
  }

  /**
   * Read content-free ledger observations for the exact live evaluation lease.
   * @param session - Session admitted by the host.
   * @param authority - The same in-process lease object returned by the admission provider.
   * @returns Reconciled observations or undefined for an absent, revoked, or unhealthy audit source.
   * A reconciled result alone is not coverage: a trusted caller must also certify the run's dispatch and terminal state.
   */
  async readEvaluationAudit(session:SessionId,authority:SessionAuthority):Promise<EvaluationAuditSnapshot|undefined>{
    await this.ready
    const live=this.authorities.get(session)
    if(!this.healthy||!live||live.value!==authority||authority.origin!=='evaluation'||!this.alive(live))return undefined
    try{
      const records=await this.owner.alairaAudit.read()
      if(!this.healthy||this.authorities.get(session)!==live||!this.alive(live))return undefined
      return reconcileEvaluationAudit(records,{ session,actor:authority.actor,policy:this.config.revision })
    }catch(error){
      this.healthy=false
      this.owner.logger.error('Evaluation audit read failed')
      return undefined
    }
  }

  private async admit(session:SessionId,invocation:RemoteInvocation|undefined):Promise<void>{
    await this.ready
    if(!invocation||invocation.peer.signal.aborted||invocation.signal.aborted)throw new Error('Authenticated host admission is required')
    // Package-only type programs may see only owner; deployment providers extend PrincipalMap.
    const principalKind=invocation.peer.principal.kind as string
    switch(principalKind){
      case 'owner':
        await this.bind(session,{ actor:brandString<AuditActorId>('host-owner'),origin:'local' })
        return
      default: break // Deployment providers extend PrincipalMap with non-owner identities.
    }
    const source=this.admissions.get(principalKind)
    if(!source)throw new Error('Remote admission is not enabled until its transport policy is available')
    const value=await source.resolve(session,invocation),authority=value?{ source,value }:undefined
    if(!authority)throw new Error('Non-local admission is unavailable')
    invocation.signal.throwIfAborted()
    invocation.peer.signal.throwIfAborted()
    await this.bindAuthority(session,authority)
  }

  private async bindAuthority(session:SessionId,authority:LiveAuthority):Promise<void>{
    if(!this.alive(authority))throw new Error('Non-local admission is unavailable')
    await this.bind(session,{ actor:authority.value.actor,origin:authority.value.origin })
    if(!this.alive(authority))throw new Error('Non-local admission expired')
    this.revocations.get(session)?.[Symbol.dispose]()
    this.authorities.set(session,authority)
    const signal=AbortSignal.any([authority.value.signal,authority.source.lifetime.signal])
    this.revocations.set(session,addAbortListener(signal,()=>{
      if(this.authorities.get(session)===authority){
        try{this.owner.get('agents')?.get(session)?.cancel({ kind:'hook',reason:'Non-local authority revoked' })}
        catch{this.owner.logger.error('Non-local agent cancellation failed')}
      }
    }))
  }

  private alive(authority:LiveAuthority):boolean{
    try{
      return this.admissions.get(authority.source.kind)===authority.source
        &&!authority.value.signal.aborted&&authority.value.alive()
    }catch{return false}
  }

  private async *auditModel(request:GenerateOptions,next:()=>AsyncIterable<StreamChunk>):AsyncIterable<StreamChunk>{
    await this.ready
    if(!this.healthy)throw new Error('Model audit is unavailable')
    const agent=this.owner.get('agents')?.currentInitiator()
    const binding=agent?this.bindings.get(agent.session.id):undefined
    const authority=agent?this.authorities.get(agent.session.id):undefined
    const fact={
      ...(binding??{ actor:brandString<AuditActorId>('host-runtime'),origin:'unknown' as const }),
      operation:brandString<AuditOperationId>(randomUUID()),
      ...(agent?{ session:agent.session.id }:{}),
      action:'model/'+createHash('sha256').update(JSON.stringify([request.provider,request.model])).digest('hex').slice(0,24),
      policy:this.config.revision,
    }
    const append=async(phase:AuditFact['phase'],result:AuditFact['result'])=>{
      try{await this.owner.alairaAudit.append({ ...fact,phase,result })}
      catch(error){this.healthy=false;throw error}
    }
    if(agent&&(!binding||binding.origin!=='local'&&(!authority||!this.alive(authority)))){
      await append('decision','deny')
      throw new Error('Model request has no live authenticated authority')
    }
    await append('decision','allow')
    let result:AuditFact['result']='cancelled'
    let terminal=false
    try{
      request.signal?.throwIfAborted()
      if(binding&&binding.origin!=='local'&&(!authority||!this.alive(authority))){
        result='deny'
        throw new Error('Model authority expired before dispatch')
      }
      for await(const chunk of next()){
        if(chunk.type==='finish'){
          terminal=true
          result=chunk.reason.kind==='error'?'failure':chunk.reason.kind==='aborted'?'cancelled':'success'
        }
        yield chunk
      }
      if(!terminal)result='unavailable'
    }catch(error){if(result!=='deny')result=request.signal?.aborted?'cancelled':'failure';throw error}
    finally{await append('outcome',request.signal?.aborted?'cancelled':result)}
  }

  private async inheritLocal(agent:Agent):Promise<void>{
    await this.ready
    if(this.bindings.has(agent.session.id)||agent.session.header.origin!=='subagent')return
    const inherited=this.admissionTail.then(async()=>{
      if(this.bindings.has(agent.session.id))return
      const agents=this.owner.get('agents'),parentId=agent.session.header.parentSession
      if(!parentId||parentId===agent.id||agents?.get(agent.id)!==agent)return
      const parent=agents.get(parentId),binding=this.bindings.get(parentId)
      if(!parent||binding?.origin!=='local')return
      const subagents=this.owner.get('subagents')
      if(!subagents)return
      try{if(subagents.rootOf(agent)!==subagents.rootOf(parent))return}catch{return}
      const children=this.owner.get('sessionProjections')?.snapshot(parent.session).values.subagentCatalog
      if(!children?.some(child=>child.id===agent.id&&child.mode==='continuable'))return
      // Both live runtime ownership and the parent-owned catalog edge are required; navigation headers do not grant authority.
      await this.bind(agent.session.id,binding)
    })
    this.admissionTail=inherited.catch(()=>{})
    await inherited
  }

  private async authorized(exec:Readonly<ToolExecution>,permit:Permit,effect:ToolEffect):Promise<boolean>{
    if(permit.binding.origin==='local')return true
    const authority=permit.authority
    if(!authority||!this.alive(authority))return false
    try{return await authority.value.authorize(exec,effect)&&this.alive(authority)}catch{return false}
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
    try{
      await this.owner.alairaAudit.append({
        ...binding,session,operation:brandString<AuditOperationId>(randomUUID()),action:'session-admission',
        policy:this.config.revision,phase:'decision',result:'allow',
      })
    }catch(error){this.healthy=false;throw error}
    this.bindings.set(session,binding)
  }

  private async preflight(exec:ToolExecution,next:()=>Promise<PreToolDecision>):Promise<PreToolDecision>{
    await this.ready
    if(exec.agent)await this.inheritLocal(exec.agent)
    if(!this.healthy)return { kind:'deny',reason:'Audit is unavailable' }
    const binding=exec.agent?this.bindings.get(exec.agent.session.id):undefined
    if(!binding){
      return this.reject(exec,{
        binding:{ actor:brandString<AuditActorId>('unbound'),origin:'unknown' },
        operation:brandString<AuditOperationId>(randomUUID()),argumentsDigest:this.argumentsDigest(exec),
      },'The session has no host-authenticated admission')
    }
    const authority=exec.agent?this.authorities.get(exec.agent.session.id):undefined
    const permit:Permit={ binding,operation:brandString<AuditOperationId>(randomUUID()),argumentsDigest:this.argumentsDigest(exec),
      ...(authority?{ authority }:{}) }
    const effect=Object.hasOwn(this.config.classes,exec.name)?this.config.classes[exec.name]:undefined
    if(!effect)return this.reject(exec,permit,'Tool has no configured effect classification')
    if(binding.origin!=='local'&&(effect==='admin'||binding.origin==='evaluation'&&(effect==='process'||effect==='network'))){
      return this.reject(exec,permit,'Tool effect is forbidden for this origin')
    }
    if(!await this.authorized(exec,permit,effect))return this.reject(exec,permit,'Non-local admission or confinement is unavailable')
    let decision=await next()
    if(binding.origin==='remote'&&effect!=='read-only'&&decision.kind==='allow'){
      decision={ kind:'ask',reason:'Remote side effects require an explicit approval' }
    }
    await this.record(exec,permit,'decision',decision.kind==='allow'?'allow':decision.kind==='ask'?'ask':decision.kind==='cancel'?'cancelled':'deny')
    if(decision.kind==='ask'){
      const agent=exec.agent
      if(!agent)return { kind:'deny',reason:'Approval requires an admitted agent' }
      const outcome=await this.owner.approval.request({
        agent,toolName:exec.name,callId:exec.callId,
        signal:authority?AbortSignal.any([exec.signal,authority.value.signal,authority.source.lifetime.signal]):exec.signal,
        ...(decision.reason?{ reason:decision.reason }:{}),
      })
      await this.record(exec,permit,'approval',outcome==='allowed-once'?'allow':outcome==='cancelled'?'cancelled':'deny')
      decision=outcome==='allowed-once'?{ kind:'allow' }:outcome==='cancelled'?{ kind:'cancel' }:{ kind:'deny',reason:'Tool approval was not granted' }
    }
    if(decision.kind==='allow'&&!await this.authorized(exec,permit,effect)){
      return this.reject(exec,permit,'Tool authority expired during approval')
    }
    if(decision.kind==='allow')this.permits.set(exec.token,permit)
    else await this.record(exec,permit,'outcome',decision.kind==='cancel'?'cancelled':'deny')
    return decision
  }

  private denial(exec:Readonly<ToolExecution>):string|undefined{
    const permit=this.permits.get(exec.token),session=exec.agent?.session
    if(!this.healthy||!permit||!session)return 'Missing audited tool authorization'
    const current=this.bindings.get(session.id)
    if(permit.binding.origin!=='local'&&(!permit.authority||this.authorities.get(session.id)!==permit.authority
      ||!this.alive(permit.authority)))return 'Non-local authority expired'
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

  private async record(exec:Readonly<ToolExecution>,permit:Permit,phase:AuditFact['phase'],result:AuditFact['result']):Promise<void>{
    try{
      await this.owner.alairaAudit.append({
        ...permit.binding,operation:permit.operation,...(exec.agent?{ session:exec.agent.session.id }:{}),
        action:exec.name,policy:this.config.revision,phase,result,
      })
      if(phase==='outcome')this.settled.add(exec)
    }catch(error){this.healthy=false;throw error}
  }
}
export default ToolPolicy
