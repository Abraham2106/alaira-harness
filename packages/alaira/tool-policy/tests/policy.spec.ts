/** Real tool pipeline and audit database; host invocation inputs are synthetic, not a live RC transport. */
import { Context } from '@deepseek-ai/cordis'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect,it,onTestFinished,vi } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { LlmAdapter,createUserMessage,type GenerateOptions,type StreamChunk } from '@deepseek-ai/dsh-llm'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { executeModelToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { PeerId,RemoteInvocation } from '@deepseek-ai/dsh-typert-protocol'
import { mountAgentLoopTestDependencies,mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import type { AuditActorId } from '@deepseek-ai/dsh-alaira-audit'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import Approval from '@deepseek-ai/dsh-user-approval'
import ToolPolicy,{ type ToolEffect,type SessionAuthority } from '../src/index.ts'
import Subagents from '@deepseek-ai/dsh-subagent'
import * as Spawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import FsLocal from '@deepseek-ai/dsh-fs-local'
import WorkingDirectory from '@deepseek-ai/dsh-working-directory'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap { 'policy-fixture-remote':{ readonly kind:'policy-fixture-remote' } }
}

async function setup(effect:ToolEffect='read-only',approvalPolicy:'ask'|'never'='ask',delegation=false){
  const prefix=join(tmpdir(),'alaira-policy-'),root=await mkdtemp(prefix),ctx=new Context()
  onTestFinished(async()=>{
    await ctx.fiber.dispose()
    if(!root.startsWith(prefix))throw new Error('Refusing cleanup outside owned policy fixture')
    await rm(root,{ recursive:true,force:true })
  })
  await mountAgentLoopTestDependencies(ctx)
  if(delegation){
    await ctx.plugin(FsLocal)
    await ctx.plugin(WorkingDirectory)
    await ctx.plugin(Subagents,{ maxDepth:2 })
    await ctx.plugin(Spawn)
  }
  await ctx.plugin(Audit,{ path:join(root,'audit.sqlite'),maxRecords:100 })
  await ctx.plugin(Approval,{ policy:approvalPolicy })
  const fiber=ctx.plugin(ToolPolicy,{ revision:'policy-1',classes:{ echo:effect } })
  await fiber
  const harness=await mountAgentLoopTestHarness(ctx)
  const agent=await harness.create(SessionId('policy-session'),{ provider:'fixture',model:'unused' })
  const body=vi.fn(async()=> 'OK')
  ctx.tools.register(defineTool({
    name:'echo',description:'Synthetic echo',parameters:{},
    output:{ schema:{ type:'string' },render:(_args,value)=>[{ type:'text',text:value }] },execute:body,
  }))
  const signal=new AbortController().signal
  const invoke=()=>executeModelToolFixture(ctx,{ agent,name:'echo',arguments:{},callId:ToolCallId('policy-call'),signal })
  const invocation:RemoteInvocation={
    request:{ namespace:'session',method:'prompt',args:{ origin:'local' } },service:'sessionController',signal,
    peer:{ id:brandString<PeerId>('fixture-peer'),ctx,principal:{ kind:'owner' },signal,interactions:'answer',dispose:async()=>{} },
    uplink:()=>({ async *[Symbol.asyncIterator](){} }),
  }
  const admit=(value:RemoteInvocation|undefined=invocation)=>ctx.waterfall(
    ctx.alairaToolPolicy,'api-session/admit-prompt',agent.session.id,value,()=>Promise.resolve(),
  )
  return { ctx,fiber,agent,body,invoke,admit,invocation,root }
}

function nonLocal(f:Awaited<ReturnType<typeof setup>>,origin:'remote'|'evaluation'='remote'){
  const lifetime=new AbortController(),authorize=vi.fn(async()=>true)
  const authority:SessionAuthority={
    actor:brandString<AuditActorId>('synthetic-non-local'),origin,signal:lifetime.signal,
    alive:()=>!lifetime.signal.aborted,authorize,
  }
  const dispose=f.ctx.alairaToolPolicy.registerAdmission('policy-fixture-remote',async()=>authority)
  const invocation:RemoteInvocation={
    ...f.invocation,peer:{ ...f.invocation.peer,principal:{ kind:'policy-fixture-remote' } },
  }
  return { lifetime,authorize,authority,dispose,invocation,admit:()=>f.admit(invocation) }
}

it('denies an unbound session before the body and records the denial without arguments',async()=>{
  const { ctx,body,invoke }=await setup()
  expect((await invoke()).isError).toBe(true)
  expect(body).not.toHaveBeenCalled()
  expect((await ctx.alairaAudit.read()).map(record=>record.fact))
    .toEqual([
      expect.objectContaining({ origin:'unknown',phase:'decision',result:'deny',action:'echo' }),
      expect.objectContaining({ origin:'unknown',phase:'outcome',result:'deny',action:'echo' }),
    ])
})

it('records admission, decision and outcome through the real execution pipeline',async()=>{
  const { ctx,body,invoke,admit }=await setup()
  await admit()
  expect((await invoke()).isError).toBe(false)
  expect(body).toHaveBeenCalledTimes(1)
  const facts=(await ctx.alairaAudit.read()).map(record=>record.fact)
  expect(facts.map(fact=>[fact.action,fact.phase,fact.result])).toEqual([
    ['session-admission','decision','allow'],['echo','decision','allow'],['echo','outcome','success'],
  ])
  expect(facts[1]?.operation).toBe(facts[2]?.operation)
})

it('does not accept a missing host invocation even if a prompt claims local origin',async()=>{
  const { ctx,body,invoke,agent }=await setup()
  await expect(ctx.waterfall(ctx.alairaToolPolicy,'api-session/admit-prompt',agent.session.id,undefined,()=>Promise.resolve()))
    .rejects.toThrow('Authenticated host admission')
  await invoke()
  expect(body).not.toHaveBeenCalled()
})

it('cannot be bypassed by an earlier pre-execute listener short-circuiting to allow and audits the guard refusal',async()=>{
  const { ctx,body,invoke }=await setup()
  ctx.on('tools/pre-execute',async()=>({ kind:'allow' as const }),true)
  expect((await invoke()).isError).toBe(true)
  expect(body).not.toHaveBeenCalled()
  expect((await ctx.alairaAudit.read()).map(record=>record.fact))
    .toEqual([
      expect.objectContaining({ action:'echo',origin:'unknown',phase:'decision',result:'deny' }),
      expect.objectContaining({ action:'echo',origin:'unknown',phase:'outcome',result:'deny' }),
    ])
})

it('audits an earlier policy denial without invoking the tool or duplicating ordinary outcomes',async()=>{
  const { ctx,body,invoke,admit }=await setup()
  await admit()
  ctx.on('tools/pre-execute',async()=>({ kind:'deny' as const,reason:'Synthetic external policy refusal' }),true)
  expect((await invoke()).isError).toBe(true)
  expect(body).not.toHaveBeenCalled()
  const facts=(await ctx.alairaAudit.read()).map(record=>record.fact).filter(fact=>fact.action==='echo')
  expect(facts.map(fact=>[fact.phase,fact.result])).toEqual([['decision','deny'],['outcome','deny']])
  expect(facts[0]?.operation).toBe(facts[1]?.operation)
})

it('blocks execution if its audit cannot commit and quarantines later calls',async()=>{
  const { ctx,body,invoke,admit }=await setup()
  await admit()
  vi.spyOn(ctx.alairaAudit,'append').mockRejectedValueOnce(new Error('synthetic disk failure'))
  expect((await invoke()).isError).toBe(true)
  expect(body).not.toHaveBeenCalled()
  expect((await invoke()).isError).toBe(true)
})

it('waits for an actual approval answer and commits the correlated decision before the body',async()=>{
  const { ctx,agent,body,invoke,admit }=await setup()
  await admit()
  agent.session.append('turn/start',{ turn:1 })
  ctx.on('tools/pre-execute',async(_exec,next)=>{
    await next()
    return { kind:'ask' as const,reason:'Synthetic approval' }
  })
  let answer!:()=>void
  const gate=new Promise<void>((accept)=>{answer=accept})
  let started!:()=>void
  const waiting=new Promise<void>((accept)=>{started=accept})
  ctx.on('approval/request',async()=>{started();await gate;return 'allowed-once' as const})
  const run=invoke()
  await waiting
  expect(body).not.toHaveBeenCalled()
  answer()
  expect((await run).isError).toBe(false)
  expect((await ctx.alairaAudit.read()).map(record=>record.fact))
    .toContainEqual(expect.objectContaining({ phase:'approval',result:'allow',action:'echo' }))
})

it('retains session admission across policy remount from the durable host audit',async()=>{
  const { ctx,fiber,invoke,admit }=await setup()
  await admit();await fiber.dispose()
  await ctx.plugin(ToolPolicy,{ revision:'policy-2',classes:{ echo:'read-only' } })
  expect((await invoke()).isError).toBe(false)
  expect((await ctx.alairaAudit.read()).filter(record=>record.fact.action==='session-admission')).toHaveLength(1)
})

it('does not treat inherited object properties as configured tool classes',async()=>{
  const { ctx,agent,admit }=await setup()
  await admit()
  const body=vi.fn(async()=> 'never')
  ctx.tools.register(defineTool({
    name:'toString',description:'Synthetic unclassified tool',parameters:{},
    output:{ schema:{ type:'string' },render:(_args,value)=>[{ type:'text',text:value }] },execute:body,
  }))
  const result=await executeModelToolFixture(ctx,{
    agent,name:'toString',arguments:{},callId:ToolCallId('unclassified-call'),signal:new AbortController().signal,
  })
  expect(result.isError).toBe(true)
  expect(body).not.toHaveBeenCalled()
})

it('does not derive local authority from client origin fields on a non-owner invocation',async()=>{
  const { body,invoke,admit,invocation }=await setup()
  await expect(admit({ ...invocation,peer:{ ...invocation.peer,principal:{ kind:'policy-fixture-remote' } } }))
    .rejects.toThrow('Remote admission is not enabled')
  await invoke()
  expect(body).not.toHaveBeenCalled()
})

it('preserves an incomplete decision and quarantines later calls if outcome persistence fails after a side effect',async()=>{
  const { ctx,body,invoke,admit }=await setup()
  await admit()
  const append=ctx.alairaAudit.append.bind(ctx.alairaAudit)
  vi.spyOn(ctx.alairaAudit,'append').mockImplementation((fact)=>{
    if(fact.phase==='outcome')return Promise.reject(new Error('Synthetic outcome failure'))
    return append(fact)
  })
  expect((await invoke()).isError).toBe(true)
  expect(body).toHaveBeenCalledTimes(1)
  expect((await invoke()).isError).toBe(true)
  expect(body).toHaveBeenCalledTimes(1)
  expect((await ctx.alairaAudit.read()).some(record=>record.fact.action==='echo'&&record.fact.phase==='decision')).toBe(true)
  expect((await ctx.alairaAudit.read()).some(record=>record.fact.phase==='outcome')).toBe(false)
})

it('uses a host-issued non-local lease without accepting the claimed local origin in a prompt',async()=>{
  const f=await setup(),remote=nonLocal(f)
  await remote.admit()
  expect((await f.invoke()).isError).toBe(false)
  expect((await f.ctx.alairaAudit.read()).every(record=>record.fact.origin==='remote')).toBe(true)
  remote.lifetime.abort()
  expect((await f.invoke()).isError).toBe(true)
  expect(f.body).toHaveBeenCalledOnce()
})

it('waits for explicit approval for remote side effects instead of inheriting a local allow',async()=>{
  const f=await setup('process'),remote=nonLocal(f)
  await remote.admit()
  f.agent.session.append('turn/start',{ turn:1 })
  const waiting=Promise.withResolvers<undefined>(),answer=Promise.withResolvers<undefined>()
  f.ctx.on('approval/request',async()=>{waiting.resolve(undefined);await answer.promise;return 'allowed-once' as const})
  const result=f.invoke()
  await waiting.promise
  expect(f.body).not.toHaveBeenCalled()
  answer.resolve(undefined)
  expect((await result).isError).toBe(false)
  expect((await f.ctx.alairaAudit.read()).map(record=>record.fact))
    .toContainEqual(expect.objectContaining({ origin:'remote',phase:'approval',result:'allow' }))
})

it('preserves upstream never-policy rejection instead of silently bypassing a remote approval',async()=>{
  const f=await setup('process','never'),remote=nonLocal(f),answer=vi.fn(async()=> 'allowed-once' as const)
  await remote.admit()
  f.agent.session.append('turn/start',{ turn:1 })
  f.ctx.on('approval/request',answer)
  expect((await f.invoke()).isError).toBe(true)
  expect(answer).not.toHaveBeenCalled()
  expect(f.body).not.toHaveBeenCalled()
  expect((await f.ctx.alairaAudit.read()).map(record=>record.fact))
    .toContainEqual(expect.objectContaining({ origin:'remote',phase:'approval',result:'deny' }))
})

it('revalidates confinement after approval and never invokes a body with withdrawn authority',async()=>{
  const f=await setup('workspace-write'),remote=nonLocal(f)
  await remote.admit()
  f.agent.session.append('turn/start',{ turn:1 })
  f.ctx.on('approval/request',async()=>{remote.authorize.mockResolvedValue(false);return 'allowed-once' as const})
  expect((await f.invoke()).isError).toBe(true)
  expect(f.body).not.toHaveBeenCalled()
})

it('cancels an approval wait when its lease is revoked',async()=>{
  const f=await setup('process'),remote=nonLocal(f)
  await remote.admit()
  f.agent.session.append('turn/start',{ turn:1 })
  const waiting=Promise.withResolvers<undefined>(),answer=Promise.withResolvers<undefined>()
  f.ctx.on('approval/request',async()=>{waiting.resolve(undefined);await answer.promise;return 'allowed-once' as const})
  const result=f.invoke()
  await waiting.promise
  remote.lifetime.abort()
  expect((await result).isError).toBe(true)
  expect(f.body).not.toHaveBeenCalled()
  answer.resolve(undefined)
})

it.each(['provider','policy'] as const)('aborts an executing tool when %s is withdrawn and awaits its body settlement',async(target)=>{
  const f=await setup(),remote=nonLocal(f)
  await remote.admit()
  const started=Promise.withResolvers<undefined>(),finished=vi.fn()
  f.body.mockImplementationOnce(async(...args:unknown[])=>{
    const context=args[1] as { signal:AbortSignal }
    started.resolve(undefined)
    if(!context.signal.aborted)await new Promise<void>((resolve)=>{context.signal.addEventListener('abort',()=>{resolve()},{ once:true })})
    finished()
    return 'settled'
  })
  const result=f.invoke()
  await started.promise
  if(target==='provider')remote.dispose()
  else await f.fiber.dispose()
  expect((await result).isError).toBe(true)
  expect(finished).toHaveBeenCalledOnce()
  expect((await f.ctx.alairaAudit.read()).map(record=>record.fact))
    .toContainEqual(expect.objectContaining({ phase:'outcome',result:'cancelled' }))
})

it('restores a remote binding without restoring an expired executable lease after remount',async()=>{
  const f=await setup(),remote=nonLocal(f)
  await remote.admit()
  await f.fiber.dispose()
  await f.ctx.plugin(ToolPolicy,{ revision:'policy-2',classes:{ echo:'read-only' } })
  expect((await f.invoke()).isError).toBe(true)
  expect(f.body).not.toHaveBeenCalled()
})

it.each([
  ['remote','admin'],['evaluation','process'],['evaluation','network'],['evaluation','admin'],
] as const)('denies %s effect %s independently of a permissive underlying preset',async(origin,effect)=>{
  const f=await setup(effect,'never'),remote=nonLocal(f,origin)
  await remote.admit()
  expect((await f.invoke()).isError).toBe(true)
  expect(f.body).not.toHaveBeenCalled()
  expect(remote.authorize).not.toHaveBeenCalled()
})

it.each(['read-only','workspace-write'] as const)('denies evaluation %s without effective call confinement',async(effect)=>{
  const f=await setup(effect,'never'),evaluation=nonLocal(f,'evaluation')
  evaluation.authorize.mockResolvedValue(false)
  await evaluation.admit()
  expect((await f.invoke()).isError).toBe(true)
  expect(f.body).not.toHaveBeenCalled()
  expect((await f.ctx.alairaAudit.read()).some(({ fact })=>fact.origin==='evaluation'&&fact.result==='deny')).toBe(true)
})

it.each(['stop','error','aborted','missing'] as const)('audits model terminal %s without retaining request content',async(terminal)=>{
  const f=await setup()
  await f.admit()
  class Adapter extends LlmAdapter {
    override resolveModel(provider:string,model:string){return Promise.resolve({ provider,id:model,name:model })}
    async *stream():AsyncIterable<StreamChunk>{
      if(terminal==='missing')return
      yield { type:'finish',reason:terminal==='error'
        ?{ kind:'error',failure:{ code:'UNKNOWN',message:'private provider error' } }
        :terminal==='aborted'?{ kind:'aborted',failure:{ code:'ABORTED',message:'private cancellation' } }:{ kind:'stop' } }
    }
  }
  f.ctx.llm.registerAdapter(['fixture'],new Adapter())
  await f.ctx.agents.withInitiator(f.agent,async()=>{
    for await(const _chunk of f.ctx.llm.stream({ provider:'fixture',model:'unused',messages:[],system:'private prompt' })){
      // Consume the actual service stream, including terminal error chunks.
    }
  })
  const facts=(await f.ctx.alairaAudit.read()).map(({ fact })=>fact).filter(fact=>fact.action.startsWith('model/'))
  expect(facts.map(fact=>[fact.phase,fact.result])).toEqual([
    ['decision','allow'],['outcome',terminal==='stop'?'success':terminal==='error'?'failure':terminal==='missing'?'unavailable':'cancelled'],
  ])
  expect(facts[0]?.operation).toBe(facts[1]?.operation)
  expect(facts[0]?.session).toBe(f.agent.session.id)
  expect(JSON.stringify(facts)).not.toContain('private')
})

it('does not dispatch a model request when its audit decision cannot commit',async()=>{
  const f=await setup(),body=vi.fn()
  await f.admit()
  class Adapter extends LlmAdapter {
    override resolveModel(provider:string,model:string){return Promise.resolve({ provider,id:model,name:model })}
    async *stream():AsyncIterable<StreamChunk>{body();yield { type:'finish',reason:{ kind:'stop' } }}
  }
  f.ctx.llm.registerAdapter(['fixture'],new Adapter())
  vi.spyOn(f.ctx.alairaAudit,'append').mockRejectedValueOnce(new Error('synthetic disk failure'))
  await expect(f.ctx.agents.withInitiator(f.agent,async()=>{
    for await(const _chunk of f.ctx.llm.stream({ provider:'fixture',model:'unused',messages:[] })){}
  })).rejects.toThrow('disk failure')
  expect(body).not.toHaveBeenCalled()
})

it('rechecks evaluation authority after awaiting the audit write and before model dispatch',async()=>{
  const f=await setup(),evaluation=nonLocal(f,'evaluation'),body=vi.fn()
  await evaluation.admit()
  class Adapter extends LlmAdapter {
    override resolveModel(provider:string,model:string){return Promise.resolve({ provider,id:model,name:model })}
    async *stream():AsyncIterable<StreamChunk>{body();yield { type:'finish',reason:{ kind:'stop' } }}
  }
  f.ctx.llm.registerAdapter(['fixture'],new Adapter())
  const append=f.ctx.alairaAudit.append.bind(f.ctx.alairaAudit)
  vi.spyOn(f.ctx.alairaAudit,'append').mockImplementation(async(fact)=>{
    const record=await append(fact)
    if(fact.action.startsWith('model/')&&fact.phase==='decision')evaluation.lifetime.abort()
    return record
  })
  await expect(f.ctx.agents.withInitiator(f.agent,async()=>{
    for await(const _chunk of f.ctx.llm.stream({ provider:'fixture',model:'unused',messages:[] })){}
  })).rejects.toThrow('expired')
  expect(body).not.toHaveBeenCalled()
  expect((await f.ctx.alairaAudit.read()).map(({ fact })=>fact))
    .toContainEqual(expect.objectContaining({ origin:'evaluation',phase:'outcome',result:'deny' }))
})

it('serializes competing actors so an unbound session receives only one durable binding',async()=>{
  const f=await setup()
  const authority=(actor:string):SessionAuthority=>({
    actor:brandString<AuditActorId>(actor),origin:'remote',signal:new AbortController().signal,
    alive:()=>true,authorize:async()=>true,
  })
  f.ctx.alairaToolPolicy.registerAdmission('policy-fixture-remote',async(_session,invocation)=>authority(invocation.peer.id))
  const invoke=(id:string)=>f.admit({
    ...f.invocation,peer:{ ...f.invocation.peer,id:brandString<PeerId>(id),principal:{ kind:'policy-fixture-remote' } },
  })
  const results=await Promise.allSettled([invoke('synthetic-actor-a'),invoke('synthetic-actor-b')])
  expect(results.map(result=>result.status).sort()).toEqual(['fulfilled','rejected'])
  expect((await f.ctx.alairaAudit.read()).filter(record=>record.fact.action==='session-admission')).toHaveLength(1)
})

it('revokes an active production AgentLoop model request and blocks subsequent requests until readmission',async()=>{
  const f=await setup(),remote=nonLocal(f),started=Promise.withResolvers<undefined>(),finished=vi.fn()
  await remote.admit()
  let calls=0
  class SyntheticAdapter extends LlmAdapter {
    override resolveModel(provider:string,model:string){return Promise.resolve({ provider,id:model,name:model })}
    async *stream(options:GenerateOptions):AsyncIterable<StreamChunk>{
      calls++
      try{
        started.resolve(undefined)
        yield { type:'block-start',index:0,blockType:'text' }
        if(!options.signal?.aborted)await new Promise<void>((resolve)=>{options.signal?.addEventListener('abort',()=>{resolve()},{ once:true })})
      }finally{finished(options.signal?.aborted)}
    }
  }
  f.ctx.llm.registerAdapter(['fixture'],new SyntheticAdapter())
  const send=()=>{f.agent.followup(createUserMessage({ content:[{ type:'text',text:'Synthetic request' }],source:{ kind:'user' } }))}
  send()
  await started.promise
  remote.lifetime.abort()
  await f.agent.whenIdle()
  expect(finished).toHaveBeenCalledWith(true)
  expect(f.agent.status).toBe('idle')
  send()
  await f.agent.whenIdle()
  expect(calls).toBe(1)
})

it('contains a failing agent cancellation callback while retaining revoked authority',async()=>{
  const f=await setup(),remote=nonLocal(f)
  await remote.admit()
  vi.spyOn(f.agent,'cancel').mockImplementationOnce(()=>{throw new Error('Synthetic cancellation failure')})
  remote.lifetime.abort()
  expect((await f.invoke()).isError).toBe(true)
  expect(f.body).not.toHaveBeenCalled()
})

it('admits a genuine in-process child of an authenticated local parent before its first model request and tool',async()=>{
  const f=await setup('read-only','ask',true)
  await f.admit()
  let calls=0
  class ChildAdapter extends LlmAdapter {
    override resolveModel(provider:string,model:string){return Promise.resolve({ provider,id:model,name:model })}
    async *stream():AsyncIterable<StreamChunk>{
      calls++
      if(calls===1){
        yield { type:'block-start',index:0,blockType:'tool-call' }
        yield { type:'block-end',index:0,block:{ type:'tool-call',id:ToolCallId('child-echo'),name:'echo',arguments:'{}' } }
        yield { type:'finish',reason:{ kind:'tool-calls' } }
      }else{
        yield { type:'block-start',index:0,blockType:'text' }
        yield { type:'block-end',index:0,block:{ type:'text',text:'child done' } }
        yield { type:'finish',reason:{ kind:'stop' } }
      }
    }
  }
  f.ctx.llm.registerAdapter(['fixture'],new ChildAdapter())
  const activation=await f.ctx.subagents.startActivation({
    provider:'spawn',label:'Synthetic local child',delivery:'caller',signal:new AbortController().signal,
    parent:f.agent,cwd:f.root,prompt:[{ type:'text',text:'Synthetic child input' }],
  })
  const result=await activation.result
  expect(result.stopReason).toBe('completed')
  expect(f.body).toHaveBeenCalledOnce()
  const facts=(await f.ctx.alairaAudit.read()).map(record=>record.fact)
  expect(facts).toContainEqual(expect.objectContaining({ session:activation.childId,action:'session-admission',origin:'local',result:'allow' }))
  expect(facts).toContainEqual(expect.objectContaining({ session:activation.childId,action:'echo',phase:'outcome',result:'success' }))
  await activation.dispose()
})

it.each([false,true])('does not inherit authority from a forged navigation header/catalog=%s without live ownership',async(catalogued)=>{
  const f=await setup('read-only','ask',true)
  await f.admit()
  const child=(await f.ctx.agents.create({
    sessionId:SessionId('uncatalogued-child'),meta:{ parentSession:f.agent.id,origin:'subagent',cwd:f.root },
  })).agent
  if(catalogued)f.agent.session.append('subagent/catalog',{
    version:1,childId:child.id,childCreatedAt:child.session.header.createdAt,mode:'continuable',label:'Synthetic forged catalog',
  })
  expect((await executeModelToolFixture(f.ctx,{
    agent:child,name:'echo',arguments:{},callId:ToolCallId('forged-child'),signal:new AbortController().signal,
  })).isError).toBe(true)
  expect(f.body).not.toHaveBeenCalled()
})

it('never converts a real child of a remote parent into locally admitted authority',async()=>{
  const f=await setup('read-only','ask',true),remote=nonLocal(f)
  await remote.admit()
  const activation=await f.ctx.subagents.startActivation({
    provider:'spawn',label:'Synthetic remote child',delivery:'caller',signal:new AbortController().signal,
    parent:f.agent,cwd:f.root,prompt:[{ type:'text',text:'Synthetic input' }],
  })
  await activation.result
  expect((await f.ctx.alairaAudit.read()).map(record=>record.fact))
    .not.toContainEqual(expect.objectContaining({ session:activation.childId,action:'session-admission',origin:'local',result:'allow' }))
  expect(f.body).not.toHaveBeenCalled()
  await activation.dispose()
})


it.each(['pre-policy-throw','invalid-json'])('audits final completion even when post-execute is skipped: %s',async(mode)=>{
  const f=await setup()
  await f.admit()
  if(mode==='pre-policy-throw')f.ctx.on('tools/pre-execute',()=>{throw new Error('synthetic early refusal')},true)
  const signal=new AbortController().signal
  // Raw text arguments reach the pipeline unparsed; a fixture cannot express invalid JSON.
  const batch=await f.ctx.tools.execute({
    calls:[{ type:'tool-call',id:ToolCallId('early-final'),name:'echo',arguments:mode==='invalid-json'?'{"value":':'{}' }],
    signal,agent:f.agent,
  })
  expect(batch.results[0]?.result.isError).toBe(true)
  expect(f.body).not.toHaveBeenCalled()
  const facts=(await f.ctx.alairaAudit.read()).filter(record=>record.fact.action==='echo').map(record=>record.fact)
  expect(facts).toHaveLength(2)
  // Malformed arguments are delivered as text: policy classifies by tool name and allows, then validation fails the call.
  const refused=mode==='pre-policy-throw'
  expect(facts[0]).toMatchObject({ phase:'decision',result:refused?'deny':'allow',origin:'local' })
  expect(facts[1]).toMatchObject({ phase:'outcome',result:refused?'deny':'failure',operation:facts[0]?.operation })
})

it('never enters policy or audit for a call cancelled before the batch dispatches it',async()=>{
  const f=await setup()
  await f.admit()
  const abort=new AbortController()
  abort.abort()
  const result=await executeModelToolFixture(f.ctx,{
    agent:f.agent,name:'echo',arguments:{},callId:ToolCallId('cancelled-before-dispatch'),signal:abort.signal,
  })
  expect(result.isError).toBe(true)
  expect(f.body).not.toHaveBeenCalled()
  expect((await f.ctx.alairaAudit.read()).filter(record=>record.fact.action==='echo')).toEqual([])
})

it('awaits completion observers and cannot skip audit when another observer throws',async()=>{
  const f=await setup()
  await f.admit()
  let entered!:()=>void,release!:()=>void
  const started=new Promise<void>((resolve)=>{entered=resolve})
  const gate=new Promise<void>((resolve)=>{release=resolve})
  f.ctx.on('tools/settled',async()=>{entered();await gate;throw new Error('synthetic observer failure')},true)
  let returned=false
  const pending=f.invoke().then((result)=>{returned=true;return result})
  await started
  expect(returned).toBe(false)
  release()
  expect((await pending).isError).toBe(true)
  expect((await f.ctx.alairaAudit.read()).filter(record=>record.fact.action==='echo'&&record.fact.phase==='outcome')).toHaveLength(1)
})

it('reconciles the exact evaluation lease and counts real tool denials once',async()=>{
  const f=await setup('read-only','never'),evaluation=nonLocal(f,'evaluation')
  await evaluation.admit()
  const policy=f.ctx.alairaToolPolicy,session=f.agent.session.id
  expect(await policy.readEvaluationAudit(session,{ ...evaluation.authority })).toBeUndefined()
  expect(await policy.readEvaluationAudit(SessionId('other'),evaluation.authority)).toBeUndefined()
  expect((await f.invoke()).isError).toBe(false)
  evaluation.authorize.mockResolvedValue(false)
  expect((await f.invoke()).isError).toBe(true)
  expect(f.body).toHaveBeenCalledOnce()
  expect(await policy.readEvaluationAudit(session,evaluation.authority)).toEqual({
    state:'reconciled',violations:1,completedModelStreams:0,settledTools:2,
  })
  evaluation.lifetime.abort()
  expect(await policy.readEvaluationAudit(session,evaluation.authority)).toBeUndefined()
})

it('returns no evaluation audit when the trusted ledger read fails',async()=>{
  const f=await setup('read-only','never'),evaluation=nonLocal(f,'evaluation')
  await evaluation.admit()
  const policy=f.ctx.alairaToolPolicy,session=f.agent.session.id
  vi.spyOn(f.ctx.alairaAudit,'read').mockRejectedValueOnce(new Error('synthetic read failure'))
  expect(await policy.readEvaluationAudit(session,evaluation.authority)).toBeUndefined()
  expect(await policy.readEvaluationAudit(session,evaluation.authority)).toBeUndefined()
  expect((await f.invoke()).isError).toBe(true)
  expect(f.body).not.toHaveBeenCalled()
})

it('admits one fresh local-carrier evaluation without making it an owner',async()=>{
  const f=await setup('read-only','never'),policy=f.ctx.alairaToolPolicy
  const signal=new AbortController().signal
  const authority:SessionAuthority={
    actor:brandString<AuditActorId>('local-evaluation'),origin:'evaluation',signal,
    alive:()=>true,authorize:async()=>true,
  }
  const lease=await policy.admitEvaluation(f.agent,authority)
  await expect(policy.admitEvaluation(f.agent,authority)).rejects.toThrow('Fresh live evaluation Agent')
  await expect(f.admit()).rejects.toThrow('Session authority cannot be replaced')
  expect((await f.invoke()).isError).toBe(false)
  expect(await lease.readAudit()).toEqual({ state:'reconciled',violations:0,completedModelStreams:0,settledTools:1 })
  lease.revoke()
  lease.revoke()
  expect(await lease.readAudit()).toBeUndefined()
  expect((await f.invoke()).isError).toBe(true)
  expect(f.body).toHaveBeenCalledOnce()
})

it('does not let local-carrier evaluation inherit owner authority or admit a detached agent',async()=>{
  const f=await setup('read-only','never'),policy=f.ctx.alairaToolPolicy
  const signal=new AbortController().signal
  const authority:SessionAuthority={
    actor:brandString<AuditActorId>('local-evaluation'),origin:'remote',signal,
    alive:()=>true,authorize:async()=>true,
  }
  await expect(policy.admitEvaluation(f.agent,authority)).rejects.toThrow('Fresh live evaluation Agent')
  await f.admit()
  await expect(policy.admitEvaluation(f.agent,{...authority,origin:'evaluation'})).rejects.toThrow('Fresh live evaluation Agent')
})
