/** Real HTTP/Connection/Peer/ACL/audit with synthetic Tailscale and credential providers, not a tailnet test. */
import { Context } from '@deepseek-ai/cordis'
import Loader,{ type ModuleLoaderV2 } from '@deepseek-ai/cordis-plugin-loader'
import { mountRootInclude } from '@deepseek-ai/dsh-app-boot'
import { HostConnectionService } from '@deepseek-ai/dsh-client-connection/src/rpc-host.ts'
import type { BrowserAuth } from '@deepseek-ai/dsh-client-connection/src/browser-auth.ts'
import type { CredentialProvider } from '@deepseek-ai/dsh-credentials'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local'
import RemoteAccess from '@deepseek-ai/dsh-api-remote-access'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import ToolPolicy from '@deepseek-ai/dsh-alaira-tool-policy'
import Approval from '@deepseek-ai/dsh-user-approval'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { SessionId } from '@deepseek-ai/dsh-session'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { PeerScope } from '@deepseek-ai/dsh-client-connection'
import { mkdtemp,writeFile,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect,it,onTestFinished,vi } from 'vitest'
import RemoteControl from '../src/index.ts'
import { TailscaleIdentity,type TailscaleNodeId } from '../src/tailscale.ts'

async function setup(enabled=true,patch:Record<string,unknown>={}){
  const prefix=join(tmpdir(),'alaira-rc-'),root=await mkdtemp(prefix),ctx=new Context()
  onTestFinished(async()=>{
    await ctx.fiber.dispose()
    vi.restoreAllMocks()
    if(!root.startsWith(prefix))throw new Error('Refusing cleanup outside owned RC fixture')
    await rm(root,{ recursive:true,force:true })
  })
  let token='',observed:PeerScope|undefined
  const local=vi.spyOn(TailscaleIdentity.prototype,'localAddress').mockResolvedValue('127.0.0.1')
  const peer=vi.spyOn(TailscaleIdentity.prototype,'peer').mockResolvedValue(brandString<TailscaleNodeId>('node-synthetic'))
  ctx.provide('credentials',{
    set:async(_ref:unknown,value:string)=>{token=value},
    resolve:async()=>token?{ value:token,source:'synthetic' }:undefined,
  } as unknown as CredentialProvider)
  // Prototype is synthetic; local CLI queries are the mocked external boundary in this carrier fixture.
  ctx.provide('subprocess',Object.create(LocalSubprocessRuntime.prototype) as SubprocessRuntime)
  await ctx.plugin((owner)=>{new HostConnectionService(owner,[],{} as BrowserAuth)})
  await ctx.plugin(RemoteAccess)
  await ctx.plugin(Audit,{ path:join(root,'audit.sqlite'),maxRecords:100 })
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(Approval,{ policy:'ask' })
  await ctx.plugin(ToolPolicy,{ revision:'rc-fixture',classes:{} })
  ctx.connection.rpc.intercept('/api',()=>true,async(_endpoint,payload,_signal,caller)=>{
    observed=caller
    const id=(payload as { session:string }).session
    const decision=ctx.remoteAccess.decide({
      principal:caller.principal,action:'session/read',resources:[{ kind:'session',id:SessionId(id) }],
    })
    return { ok:true,value:{ decision:decision.kind,principal:caller.principal.kind } }
  })
  const path=join(root,'cordis.yml')
  await writeFile(path,JSON.stringify([{ id:'rc',name:'fixture-rc',config:{
    enabled,address:'100.64.1.2',executable:process.execPath,
    grants:[{ node:'node-synthetic',sessions:['allowed-session'],actions:['session/read'] }],...patch,
  } }]))
  ctx.baseUrl=pathToFileURL(root).href+'/'
  await ctx.plugin(Loader)
  const importer:ModuleLoaderV2={
    version:'v2',loadCache:new Map(),import:async(name)=>{
      if(name!=='fixture-rc')throw new Error('Unexpected RC module')
      return RemoteControl
    },
    register():never{throw new Error('Unexpected module hook')},
    getOrCreateModuleJob():never{throw new Error('Unexpected module job')},
    resolveSync():never{throw new Error('Unexpected module resolution')},
    load():never{throw new Error('Unexpected module load')},
  }
  ctx.loader.internal=importer
  await mountRootInclude(ctx,path)
  await ctx.loader.await()
  if(enabled)await expect.poll(()=>ctx.alairaRemoteControl.origin).toMatch(/^http:\/\/127\.0\.0\.1:/)
  const send=(session='allowed-session',headers:Record<string,string>={},body?:string)=>fetch(`${ctx.alairaRemoteControl.origin}/api/session/read`,{
    method:'POST',headers:{ authorization:`Bearer ${token}`,'content-type':'application/json',...headers },
    body:body??JSON.stringify({ type:'client-request',rpcId:'fixture',method:'session/read',payload:{ session } }),
  })
  return { ctx,local,peer,send,observed:()=>observed,token:()=>token,replaceStoredToken:(value:string)=>{token=value} }
}

it('boots disabled through YAML without probing, writing a credential or exposing a listener',async()=>{
  const f=await setup(false)
  expect(f.ctx.alairaRemoteControl.origin).toBeUndefined()
  expect(f.local).not.toHaveBeenCalled()
  expect(f.token()).toBe('')
})

it('carries a non-owner Peer, exact session grants and durable admission, ignoring spoofed identity headers',async()=>{
  const f=await setup()
  const response=await f.send('allowed-session',{ 'x-tailscale-user-login':'owner','x-peer-id':'owner' })
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ result:{ value:{ decision:'allow',principal:'alaira-remote' } } })
  expect(f.peer).toHaveBeenCalledWith('127.0.0.1',expect.any(AbortSignal))
  expect(f.observed()?.signal.aborted).toBe(true)
  expect(await (await f.send('other-session')).json()).toMatchObject({ result:{ value:{ decision:'deny' } } })
  const facts=(await f.ctx.alairaAudit.read()).map(record=>record.fact)
  expect(facts).toHaveLength(2)
  expect(JSON.stringify(facts)).not.toContain(f.token())
  expect(JSON.stringify(facts)).not.toContain('node-synthetic')
  expect(facts[0]).toMatchObject({ origin:'remote',action:'rc-admission',result:'allow' })
  const caller=f.observed()
  if(!caller)throw new Error('Missing observed Peer')
  expect(f.ctx.remoteAccess.decide({ principal:caller.principal,action:'session/read',resources:[{ kind:'global' }] }).kind).toBe('deny')
})

it('rejects bad tokens, browser origins and oversized bodies, then rotates and revokes credentials',async()=>{
  const f=await setup(true,{ maxRequestBytes:128 })
  expect((await f.send('allowed-session',{ authorization:'Bearer wrong' })).status).toBe(401)
  expect((await f.send('allowed-session',{ origin:'https://attacker.invalid' })).status).toBe(403)
  expect(f.peer).not.toHaveBeenCalled()
  expect((await f.send('allowed-session',{},'x'.repeat(129))).status).toBe(413)
  const previous=f.token(),url=f.ctx.alairaRemoteControl.origin
  await f.ctx.alairaRemoteControl.rotateToken()
  expect(f.token()).not.toBe(previous)
  expect((await f.send('allowed-session',{ authorization:`Bearer ${previous}` })).status).toBe(401)
  await f.ctx.alairaRemoteControl.revoke()
  expect(f.ctx.alairaRemoteControl.origin).toBeUndefined()
  await expect(fetch(`${url}/api/session/read`)).rejects.toThrow()
})

it('bounds global request attempts before invoking local identity queries',async()=>{
  const f=await setup(true,{ requestsPerMinute:1 })
  expect((await f.send('allowed-session',{ authorization:'Bearer wrong' })).status).toBe(401)
  expect((await f.send()).status).toBe(429)
  expect(f.peer).not.toHaveBeenCalled()
})

it('denies an unlisted daemon identity or failed audit append before RPC dispatch',async()=>{
  const f=await setup()
  f.peer.mockResolvedValueOnce(brandString<TailscaleNodeId>('unlisted-synthetic'))
  expect((await f.send()).status).toBe(403)
  expect(f.observed()).toBeUndefined()
  expect((await f.ctx.alairaAudit.read())[0]?.fact.result).toBe('deny')
  vi.spyOn(f.ctx.alairaAudit,'append').mockRejectedValueOnce(new Error('Synthetic storage failure'))
  expect((await f.send()).status).toBe(403)
  expect(f.observed()).toBeUndefined()
})

it('expires the process token and closes the listening socket without an HTTP request',async()=>{
  const f=await setup(true,{ tokenTtlMs:500 })
  const url=f.ctx.alairaRemoteControl.origin
  await expect.poll(()=>f.ctx.alairaRemoteControl.origin,{ timeout:2000 }).toBeUndefined()
  await expect(fetch(`${url}/api/session/read`)).rejects.toThrow()
})

it('re-resolves the credential and rejects an old token after an external store change',async()=>{
  const f=await setup(),previous=f.token()
  f.replaceStoredToken('x'.repeat(43))
  expect((await f.send('allowed-session',{ authorization:`Bearer ${previous}` })).status).toBe(401)
  expect(f.peer).not.toHaveBeenCalled()
})
