/** Production tools and audit services with a real test-only YAML composition. */
import { Context } from '@deepseek-ai/cordis'
import Loader,{ type ModuleLoaderV2 } from '@deepseek-ai/cordis-plugin-loader'
import { mountRootInclude } from '@deepseek-ai/dsh-app-boot'
import { mountAgentLoopTestDependencies,mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import Approval from '@deepseek-ai/dsh-user-approval'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { executeModelToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { SessionId } from '@deepseek-ai/dsh-session'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { mkdtemp,writeFile,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect,it,onTestFinished,vi } from 'vitest'
import ToolPolicy from '../src/index.ts'

it('boots the guard from YAML, denies an unbound call and withdraws the guard on fiber disposal',async()=>{
  const prefix=join(tmpdir(),'alaira-policy-loader-'),root=await mkdtemp(prefix),ctx=new Context()
  onTestFinished(async()=>{
    await ctx.fiber.dispose()
    if(!root.startsWith(prefix))throw new Error('Refusing cleanup outside owned policy fixture')
    await rm(root,{ recursive:true,force:true })
  })
  await mountAgentLoopTestDependencies(ctx)
  const path=join(root,'cordis.yml')
  await writeFile(path,JSON.stringify([
    { id:'audit',name:'fixture-audit',config:{ path:join(root,'audit.sqlite'),maxRecords:100 } },
    { id:'approval',name:'fixture-approval',config:{ policy:'ask' } },
    { id:'tool-policy',name:'fixture-tool-policy',config:{ revision:'policy-1',classes:{ echo:'read-only' } } },
  ]))
  ctx.baseUrl=pathToFileURL(root).href+'/'
  await ctx.plugin(Loader)
  const modules=new Map<string,unknown>([
    ['fixture-audit',Audit],['fixture-approval',Approval],['fixture-tool-policy',ToolPolicy],
  ])
  const importer:ModuleLoaderV2={
    version:'v2',loadCache:new Map(),import:async(name)=>{
      if(!modules.has(name))throw new Error('Unexpected policy fixture module')
      return modules.get(name)
    },
    register():never{throw new Error('Unexpected module hook')},
    getOrCreateModuleJob():never{throw new Error('Unexpected module job')},
    resolveSync():never{throw new Error('Unexpected module resolution')},
    load():never{throw new Error('Unexpected module load')},
  }
  ctx.loader.internal=importer
  await mountRootInclude(ctx,path)
  await ctx.loader.await()
  expect(ctx.alairaToolPolicy).toBeDefined()
  const harness=await mountAgentLoopTestHarness(ctx)
  const agent=await harness.create(SessionId('loader-policy-session'),{ provider:'fixture',model:'unused' })
  const body=vi.fn(async()=> 'OK')
  ctx.tools.register(defineTool({
    name:'echo',description:'Synthetic echo',parameters:{},
    output:{ schema:{ type:'string' },render:(_args,value)=>[{ type:'text',text:value }] },execute:body,
  }))
  const execute=()=>executeModelToolFixture(ctx,{
    agent,name:'echo',arguments:{},callId:ToolCallId('loader-call'),signal:new AbortController().signal,
  })
  expect((await execute()).isError).toBe(true)
  expect(body).not.toHaveBeenCalled()
  expect((await ctx.alairaAudit.read()).map(record=>record.fact.result)).toEqual(['deny','deny'])
  const policyFiber=[...ctx.loader.entries()].find(entry=>entry.options.id==='tool-policy')?.fiber
  if(!policyFiber)throw new Error('Missing loaded policy fiber')
  await policyFiber.dispose()
  expect((await execute()).isError).toBe(false)
  expect(body).toHaveBeenCalledOnce()
})
