/** Opt-in, direct Tailscale HTTP carrier over the existing Connection/Gateway authorization path. */
import { createHash,randomBytes,randomUUID,timingSafeEqual } from 'node:crypto'
import { createServer,type IncomingMessage,type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { Context,Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { bridgeNodeHttp,type PeerScope } from '@deepseek-ai/dsh-client-connection'
import type { RemoteAccessAction } from '@deepseek-ai/dsh-api-remote-access'
import type { AuditActorId,AuditOperationId } from '@deepseek-ai/dsh-alaira-audit'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-subprocess'
import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local'
import type {} from '@deepseek-ai/dsh-alaira-tool-policy'
import { TailscaleIdentity,type TailscaleNodeId } from './tailscale.ts'

interface Grant {
  /** Exact Tailscale node identity established from the accepted socket. */
  node:string
  /** Exact session identities available to this node; no owner-wide authority. */
  sessions:string[]
  /** Explicit remote-access actions for these sessions, checked by the carrier. */
  actions:string[]
}
interface Config {
  /** Explicit opt-in; disabled instances open no remote listener. */
  enabled:boolean
  /** Local Tailscale IPv4 verified against the local daemon before binding. */
  address:string
  /** Port for the independent Tailscale HTTP listener. */
  port:number
  /** Owner-selected Tailscale executable used for bounded local identity queries. */
  executable:string
  /** Credential reference for the dedicated carrier token, never a local browser credential. */
  credential:string
  /** Owner-assigned carrier policy revision correlated with admission audit. */
  revision:string
  /** Exact per-node session and action grants; an absent grant denies access. */
  grants:Grant[]
  /** Maximum lifetime in milliseconds of the independently issued remote token. */
  tokenTtlMs:number
  /** Per-node request admission ceiling per minute. */
  requestsPerMinute:number
  /** Maximum simultaneous carrier requests. */
  maxConcurrent:number
  /** Maximum bytes accepted for one carrier request body. */
  maxRequestBytes:number
  /** Deadline in milliseconds for a local Tailscale identity subprocess query. */
  queryTimeoutMs:number
  /** Managed subprocess termination grace in milliseconds for identity queries. */
  queryGraceMs:number
  /** Maximum captured output bytes for a local identity query. */
  queryMaxBytes:number
}

declare module '@deepseek-ai/cordis' { interface Context { alairaRemoteControl:RemoteControl } }
declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap { 'alaira-remote':{ readonly kind:'alaira-remote';readonly node:TailscaleNodeId } }
}

/** Independent listener; no local browser credential, forwarded identity or owner principal is accepted. */
export class RemoteControl extends Service {
  static inject=['connection','remoteAccess','credentials','subprocess','alairaAudit','alairaToolPolicy']
  static Config:z<Config>=z.object({
    enabled:z.boolean().default(false),address:z.string().default(''),port:z.natural().max(65535).default(0),
    executable:z.string().default(''),credential:z.string().default('ALAIRA_REMOTE_CONTROL_TOKEN'),
    revision:z.string().default('rc-v1'),grants:z.array(z.object({
      node:z.string().required(),sessions:z.array(z.string()).required(),actions:z.array(z.string()).required(),
    })).default([]),tokenTtlMs:z.natural().min(1).max(2_147_483_647).default(900_000),
    requestsPerMinute:z.natural().min(1).default(30),maxConcurrent:z.natural().min(1).default(2),
    maxRequestBytes:z.natural().min(1).default(1_048_576),
    queryTimeoutMs:z.natural().min(1).max(2_147_483_647).default(5000),
    queryGraceMs:z.natural().min(1).max(2_147_483_647).default(1000),
    queryMaxBytes:z.natural().min(1).max(2_147_483_647).default(1_048_576),
  })
  private readonly lifetime=new AbortController()
  private readonly sockets=new Set<Socket>()
  private readonly peers=new Set<PeerScope>()
  private readonly pending=new Set<Promise<void>>()
  private readonly server=createServer((req,res)=>{
    const pending=this.request(req,res)
    this.pending.add(pending)
    void pending.finally(()=>this.pending.delete(pending)).catch(()=>res.destroy())
  })
  private identity:TailscaleIdentity|undefined
  private token:Buffer|undefined
  private authorityLifetime=new AbortController()
  private rotation:Promise<void>|undefined
  private expires=0
  private timer:ReturnType<typeof setTimeout>|undefined
  private minute=0
  private requests=0
  private active=0
  private address:string|undefined

  /** @param owner - host composition; requires local processes, Connection, ACL, audit and audited tool policy.
   * @param config - disabled by default; enabled deployments declare exact node/session/endpoint grants.
   */
  constructor(private readonly owner:Context,private readonly config:Config){
    super(owner,'alairaRemoteControl')
    if(!config.enabled)return
    if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/.test(config.revision))throw new Error('Invalid RC revision')
    const nodes=new Set<string>()
    for(const grant of config.grants){
      if(!/^[A-Za-z0-9_-]{1,128}$/.test(grant.node)||nodes.has(grant.node))throw new Error('Invalid or repeated RC node grant')
      nodes.add(grant.node)
      if(!grant.sessions.length||grant.sessions.some(id=>!id||id.length>200))throw new Error('RC requires explicit sessions')
      if(!grant.actions.length||grant.actions.some(action=>! /^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(action))){
        throw new Error('RC requires exact endpoint grants')
      }
    }
    credentialRef(config.credential)
    if(!/^ALAIRA_REMOTE_CONTROL_[A-Z0-9_]+$/.test(config.credential))throw new Error('RC requires its own credential namespace')
    const identity=new TailscaleIdentity(owner.subprocess,{
      executable:config.executable,timeoutMs:config.queryTimeoutMs,graceMs:config.queryGraceMs,maxOutputBytes:config.queryMaxBytes,
    })
    this.identity=identity
    owner.alairaToolPolicy.registerAdmission('alaira-remote',async(session,invocation)=>{
      const peer=invocation.peer,principal=peer.principal,token=this.token
      if(!this.peers.has(peer)||principal.kind!=='alaira-remote'||!token)return undefined
      const grant=config.grants.find(item=>item.node===principal.node)
      if(!grant?.sessions.includes(session)||!grant.actions.includes('session/prompt'))return undefined
      const alive=()=>this.valid()&&this.token===token&&grant.sessions.includes(session)&&grant.actions.includes('session/prompt')
      const stored=await owner.credentials.resolve(credentialRef(config.credential))
      if(!stored||!timingSafeEqual(createHash('sha256').update(stored.value).digest(),token)||!alive())return undefined
      return {
        actor:this.actor(principal.node),origin:'remote',signal:this.authorityLifetime.signal,alive,
        // Prompt authority does not certify native tool confinement; no remote tool is enabled by this carrier alone.
        authorize:()=>Promise.resolve(false),
      }
    })
    owner.remoteAccess.registerPolicy('alaira-remote',{
      bindings:(principal)=>{
        if(!this.valid())return []
        const grant=config.grants.find(item=>item.node===principal.node)
        return grant?.sessions.map(id=>({
          role:{ name:'alaira-remote-session',resource:'session',actions:grant.actions as RemoteAccessAction[] },
          resource:{ kind:'session',id:SessionId(id) },
        }))??[]
      },
    })
    this.server.on('connection',(socket)=>{
      this.sockets.add(socket)
      socket.once('close',()=>this.sockets.delete(socket))
    })
    this.server.requestTimeout=config.queryTimeoutMs
    this.server.headersTimeout=config.queryTimeoutMs
    this.server.maxConnections=config.maxConcurrent
    this.server.on('error',()=>{void this.revoke().catch(()=>{owner.logger.error('Remote Control teardown failed')})})
    owner.effect(async()=>{
      try{
        if(!(owner.subprocess instanceof LocalSubprocessRuntime))throw new Error('RC identity queries require the local subprocess provider')
        const address=await identity.localAddress(config.address,this.lifetime.signal)
        await this.rotateToken()
        await new Promise<void>((resolve,reject)=>{
          this.server.once('error',reject)
          this.server.listen(config.port,address,()=>{this.server.off('error',reject);resolve()})
        })
        const bound=this.server.address()
        if(typeof bound!=='object'||bound===null||bound.address!==address)throw new Error('RC listener address readback failed')
        this.address=`http://${address}:${String(bound.port)}`
      }catch(error){await this.revoke();throw error}
      return()=>this.revoke()
    },'alaira Remote Control listener')
  }

  /** Read the bound address; disabled, expired and failed listeners return undefined. */
  get origin():string|undefined{return this.valid()?this.address:undefined}

  /**
   * Replace the dedicated host credential and disconnect every old Peer/socket.
   * The secret is available only through the injected host credential store, never in this result.
   */
  async rotateToken():Promise<void>{
    if(!this.config.enabled||this.lifetime.signal.aborted)throw new Error('Remote Control is disabled')
    if(this.rotation)throw new Error('Remote Control token rotation is already in progress')
    const operation=this.rotate()
    this.rotation=operation
    try{await operation}finally{this.rotation=undefined}
  }

  private async rotate():Promise<void>{
    this.token=undefined
    this.authorityLifetime.abort()
    clearTimeout(this.timer)
    await this.disconnect()
    const value=randomBytes(32).toString('base64url')
    await this.owner.credentials.set(credentialRef(this.config.credential),value)
    this.lifetime.signal.throwIfAborted()
    this.authorityLifetime=new AbortController()
    this.token=createHash('sha256').update(value).digest()
    this.expires=performance.now()+this.config.tokenTtlMs
    this.timer=setTimeout(()=>{void this.revoke().catch(()=>{this.owner.logger.error('Remote Control teardown failed')})},this.config.tokenTtlMs)
    this.timer.unref()
    this.owner.remoteAccess.invalidate()
  }

  /** Stop admission, invalidate the token, close listener and cancel all owned Peer scopes. */
  async revoke():Promise<void>{
    this.lifetime.abort()
    this.authorityLifetime.abort()
    this.token=undefined
    clearTimeout(this.timer)
    this.owner.remoteAccess.invalidate()
    const closed=new Promise<void>((resolve)=>{this.server.close(()=>{resolve()})})
    const rotation=this.rotation?.catch((error:unknown)=>{if(error!==this.lifetime.signal.reason)throw error})
    const settled=await Promise.allSettled([closed,this.disconnect(),...this.pending,...rotation?[rotation]:[]])
    const failures=settled.filter(result=>result.status==='rejected').map(result=>result.reason as unknown)
    if(failures.length)throw new AggregateError(failures,'Remote Control teardown failed')
    // Do not remove a credential replaced by a host action outside this service.
    // No retained value is usable after this lifetime; a new instance always rotates before listening.
  }

  private valid():boolean{return !this.lifetime.signal.aborted&&this.token!==undefined&&performance.now()<this.expires}
  private actor(node:TailscaleNodeId):AuditActorId{
    return brandString<AuditActorId>(`rc-${createHash('sha256').update(node).digest('hex')}`)
  }
  private async disconnect():Promise<void>{
    for(const socket of this.sockets)socket.destroy()
    const peers=[...this.peers]
    this.peers.clear()
    const settled=await Promise.allSettled(peers.map(peer=>peer.dispose()))
    const failures=settled.filter(result=>result.status==='rejected').map(result=>result.reason as unknown)
    if(failures.length)throw new AggregateError(failures,'Remote Control Peer disposal failed')
  }
  private async request(req:IncomingMessage,res:ServerResponse):Promise<void>{
    const refuse=(status:number):void=>{res.writeHead(status,{ connection:'close','cache-control':'no-store' });res.end()}
    // One global bucket bounds unauthenticated work and memory; per-node quotas can be added when needed.
    const minute=Math.floor(performance.now()/60_000)
    if(minute!==this.minute){this.minute=minute;this.requests=0}
    if(++this.requests>this.config.requestsPerMinute||this.active>=this.config.maxConcurrent){refuse(429);return}
    if(!this.valid()||!this.address||!this.identity){refuse(401);return}
    if(req.headers.origin!==undefined||req.headers.host!==new URL(this.address).host){refuse(403);return}
    if(req.method!=='POST'||!/^\/api\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(req.url??'')){refuse(404);return}
    const auth=req.headers.authorization
    if(typeof auth!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(auth)){refuse(401);return}
    const hash=createHash('sha256').update(auth.slice(7)).digest(),token=this.token
    if(!token||!timingSafeEqual(hash,token)){refuse(401);return}
    this.active++
    let peer:PeerScope|undefined
    try{
      const controller=new AbortController()
      res.once('close',()=>{controller.abort()})
      const signal=AbortSignal.any([this.lifetime.signal,controller.signal])
      const stored=await this.owner.credentials.resolve(credentialRef(this.config.credential))
      if(!stored||!timingSafeEqual(createHash('sha256').update(stored.value).digest(),token)){
        refuse(401)
        return
      }
      signal.throwIfAborted()
      const local=await this.identity.localAddress(this.config.address,signal)
      if(req.socket.localAddress!==local)throw new Error('RC socket address changed')
      const node=await this.identity.peer(req.socket.remoteAddress??'',signal)
      const grant=this.config.grants.find(item=>item.node===node)
      const allowed=grant!==undefined&&this.valid()&&this.token===token
      await this.owner.alairaAudit.append({
        operation:brandString<AuditOperationId>(randomUUID()),actor:this.actor(node),origin:'remote',
        action:'rc-admission',policy:this.config.revision,phase:'decision',result:allowed?'allow':'deny',
      })
      if(!allowed){refuse(403);return}
      if(!this.valid()||this.token!==token){refuse(401);return}
      signal.throwIfAborted()
      peer=this.owner.connection.createPeer({ principal:{ kind:'alaira-remote',node },interactions:'none' })
      this.peers.add(peer)
      await bridgeNodeHttp(req,res,this.owner.connection.createSharedFetchHandler('/api'),peer,this.config.maxRequestBytes)
    }catch{
      if(!res.headersSent&&!res.destroyed)refuse(403)
      else res.destroy()
    }finally{
      this.active--
      if(peer){this.peers.delete(peer);await peer.dispose()}
    }
  }
}
export default RemoteControl
