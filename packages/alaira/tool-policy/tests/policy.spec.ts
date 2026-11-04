/** Real tool pipeline and audit database; host invocation inputs are synthetic, not a live RC transport. */
import { Context } from '@deepseek-ai/cordis'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect,it,onTestFinished,vi } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { PeerId,RemoteInvocation } from '@deepseek-ai/dsh-typert-protocol'
import { mountAgentLoopTestDependencies,mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import Approval from '@deepseek-ai/dsh-user-approval'
import ToolPolicy from '../src/index.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap { 'policy-fixture-remote':{ readonly kind:'policy-fixture-remote' } }
}

async function setup(){
  const prefix=join(tmpdir(),'alaira-policy-'),root=await mkdtemp(prefix),ctx=new Context()
  onTestFinished(async()=>{
    await ctx.fiber.dispose()
    if(!root.startsWith(prefix))throw new Error('Refusing cleanup outside owned policy fixture')
    await rm(root,{ recursive:true,force:true })
  })
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(Audit,{ path:join(root,'audit.sqlite'),maxRecords:100 })
  await ctx.plugin(Approval,{ policy:'ask' })
  const fiber=ctx.plugin(ToolPolicy,{ revision:'policy-1',classes:{ echo:'read-only' } })
  await fiber
  const harness=await mountAgentLoopTestHarness(ctx)
  const agent=await harness.create(SessionId('policy-session'),{ provider:'fixture',model:'unused' })
  const body=vi.fn(async()=> 'OK')
  ctx.tools.register(defineTool({
    name:'echo',description:'Synthetic echo',parameters:{},
    output:{ schema:{ type:'string' },render:(_args,value)=>[{ type:'text',text:value }] },execute:body,
  }))
  const signal=new AbortController().signal
  const invoke=()=>ctx.tools.execute({ agent,name:'echo',arguments:{},callId:ToolCallId('policy-call'),signal })
  const invocation:RemoteInvocation={
    request:{ namespace:'session',method:'prompt',args:{ origin:'local' } },service:'sessionController',signal,
    peer:{ id:brandString<PeerId>('fixture-peer'),ctx,principal:{ kind:'owner' },signal,interactions:'answer',dispose:async()=>{} },
    uplink:()=>({ async *[Symbol.asyncIterator](){} }),
  }
  const admit=(value:RemoteInvocation|undefined=invocation)=>ctx.waterfall(
    ctx.alairaToolPolicy,'api-session/admit-prompt',agent.session.id,value,()=>Promise.resolve(),
  )
  return { ctx,fiber,agent,body,invoke,admit,invocation }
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

it('cannot be bypassed by an earlier pre-execute listener short-circuiting to allow',async()=>{
  const { ctx,body,invoke }=await setup()
  ctx.on('tools/pre-execute',async()=>({ kind:'allow' as const }),true)
  expect((await invoke()).isError).toBe(true)
  expect(body).not.toHaveBeenCalled()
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
  const result=await ctx.tools.execute({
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
