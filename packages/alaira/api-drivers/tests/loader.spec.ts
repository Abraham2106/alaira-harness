/** Synthetic pricing and loopback SSE; no provider account, real credential or cloud request is used. */
import { createServer,type IncomingMessage,type ServerResponse } from 'node:http'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context,resolveConfig } from '@deepseek-ai/cordis'
import Loader,{ type ModuleLoaderV2 } from '@deepseek-ai/cordis-plugin-loader'
import type { Agent } from '@deepseek-ai/dsh-agent'
import LlmRuntime,{ type GenerateOptions, type LlmCallConfig, type StreamChunk } from '@deepseek-ai/dsh-llm'
import * as PiAi from '@deepseek-ai/dsh-llm-pi-ai'
import * as DeepSeek from '@deepseek-ai/dsh-llm-deepseek-api-key'
import DeepSeekAuth from '@deepseek-ai/dsh-deepseek-auth'
import DriverRegistry,{ type DriverId } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { DriverError } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { deadline } from '@deepseek-ai/dsh-timeout'
import { exerciseModelDriverContract } from '@deepseek-ai/dsh-alaira-kernel-contracts/src/conformance.ts'
import { brandString } from '@deepseek-ai/dsh-brand'
import { mountRootInclude } from '@deepseek-ai/dsh-app-boot'
import { expect,it,onTestFinished,vi } from 'vitest'
import ApiDrivers from '../src/index.ts'
import type { RequestPolicy } from '../src/types.ts'

const policy:RequestPolicy={
  inputMicroUsdPerMillion:1000,outputMicroUsdPerMillion:1000,maxEstimatedMicroUsd:100,
  maxOutputTokens:32,overheadTokens:32,validUntil:'2099-01-01T00:00:00.000Z',source:'https://example.test/synthetic-pricing',
}
const request:GenerateOptions={
  provider:'openrouter',model:'synthetic-model',maxTokens:32,
  messages:[{ role:'user',content:[{ type:'text',text:'Hello' }] }],
}

async function setup(
  price:RequestPolicy|null=policy,provider:'openrouter'|'deepseek-official'='openrouter',
  options:{ hold?:boolean;bare?:boolean;contextWindow?:number }={},
){
  const prefix=join(tmpdir(),'alaira-api-loader-'),root=await mkdtemp(prefix),ctx=new Context()
  const requests:unknown[]=[]
  let started!:()=>void
  const received=new Promise<void>((accept)=>{started=accept})
  const server=createServer((req,res)=>{
    void respond(req,res).catch((error:unknown)=>{res.destroy(error instanceof Error?error:undefined)})
  })
  async function respond(req:IncomingMessage,res:ServerResponse):Promise<void>{
    let input=''
    for await(const chunk of req)input+=String(chunk)
    requests.push(JSON.parse(input))
    res.writeHead(200,{ 'content-type':'text/event-stream' })
    started()
    if(provider==='deepseek-official'){
      const events=[
        { type:'message_start',message:{ id:'synthetic-message',type:'message',role:'assistant',model:request.model,
          content:[],stop_reason:null,stop_sequence:null,usage:{ input_tokens:2,output_tokens:0 } } },
        { type:'content_block_start',index:0,content_block:{ type:'text',text:'' } },
        { type:'content_block_delta',index:0,delta:{ type:'text_delta',text:'OK' } },
        { type:'content_block_stop',index:0 },
        { type:'message_delta',delta:{ stop_reason:'end_turn',stop_sequence:null },usage:{ output_tokens:1 } },
        { type:'message_stop' },
      ]
      for(const event of events)res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
      res.end();return
    }
    res.write(`data: ${JSON.stringify({ choices:[{ index:0,delta:{ content:'OK' },finish_reason:null }] })}\n\n`)
    if(options.hold)return
    res.write(`data: ${JSON.stringify({ choices:[{ index:0,delta:{},finish_reason:'stop' }],usage:{ prompt_tokens:2,completion_tokens:1 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  }
  onTestFinished(async()=>{
    await ctx.fiber.dispose()
    server.closeAllConnections()
    await new Promise<void>((accept,reject)=>server.close((error)=>{if(error)reject(error);else accept()}))
    vi.unstubAllEnvs()
    if(!root.startsWith(prefix))throw new Error('Refusing cleanup outside owned API fixture directory')
    await rm(root,{ recursive:true,force:true })
  })
  await new Promise<void>(accept=>server.listen(0,'127.0.0.1',accept))
  const address=server.address()
  if(!address||typeof address==='string')throw new Error('No fixture server address')
  vi.stubEnv('ALAIRA_API_FIXTURE_KEY','synthetic-key')
  vi.stubEnv('DSH_HOME',root)
  const profile={
    api:'openai-completions',baseURL:`http://127.0.0.1:${address.port}/v1`,apiKeyEnv:'ALAIRA_API_FIXTURE_KEY',
    models:[{ id:request.model,contextWindow:options.contextWindow??4096,maxTokens:price?.maxOutputTokens??32,input:['text'],reasoningEfforts:false }],
    compat:{ supportsStore:false,supportsDeveloperRole:false,supportsReasoningEffort:false,maxTokensField:'max_tokens' },
  }
  const rows=[
    { id:'llm',name:'fixture-llm' },{ id:'drivers',name:'fixture-drivers' },
    { id:'deepseek-auth',name:'fixture-deepseek-auth' },
    provider==='openrouter'?{ id:'pi-ai',name:'fixture-pi-ai',config:{ providers:{ openrouter:profile } } }
      :{ id:'deepseek',name:'fixture-deepseek',config:{ baseURL:profile.baseURL,apiKeyEnv:'ALAIRA_API_FIXTURE_KEY',
        models:[{ id:request.model,contextWindow:4096,maxTokens:32 }] } },
    { id:'api',name:'fixture-api',...(options.bare?{}:{
      config:{ providers:[provider],policies:price?{ [provider]:{ [request.model]:price } }:{} },
    }) },
  ]
  const path=join(root,'cordis.yml')
  await writeFile(path,JSON.stringify(rows))
  ctx.baseUrl=pathToFileURL(root).href+'/'
  await ctx.plugin(Loader)
  const modules=new Map<string,unknown>([
    ['fixture-llm',LlmRuntime],['fixture-drivers',DriverRegistry],['fixture-pi-ai',PiAi],['fixture-api',ApiDrivers],
    ['fixture-deepseek',DeepSeek],['fixture-deepseek-auth',DeepSeekAuth],
  ])
  const importer:ModuleLoaderV2={
    version:'v2',loadCache:new Map(),import:async(name)=>{
      if(!modules.has(name))throw new Error(`Unexpected API fixture module: ${name}`)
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
  return { ctx,requests,received }
}

async function collect(stream:AsyncIterable<StreamChunk>):Promise<StreamChunk[]>{
  const chunks:StreamChunk[]=[]
  for await(const chunk of stream)chunks.push(chunk)
  return chunks
}

it.each(['openrouter','deepseek-official'] as const)('publishes %s through YAML and disposes its real adapter bridge',async(provider)=>{
  const { ctx,requests }=await setup(policy,provider)
  expect(ctx.alairaApiDrivers.status()).toEqual([{ provider,adapterRegistered:true,configuredModels:1 }])
  expect(requests).toHaveLength(0)
  const id=brandString<DriverId>(`api:${provider}`)
  const frozen=Object.freeze({ ...request,provider })
  const chunks=await exerciseModelDriverContract(ctx.alairaDrivers.model(id),frozen)
  expect(chunks).toContainEqual(expect.objectContaining({ type:'text-delta',text:'OK' }))
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ max_tokens:32,model:'synthetic-model' })
  const registry=ctx.alairaDrivers
  await ctx.fiber.dispose()
  expect(registry.list()).toEqual([])
}, 60_000)

it.each([
  { label:'missing tariff',price:null },
  { label:'expired tariff',price:{ ...policy,validUntil:'2000-01-01T00:00:00.000Z' } },
  { label:'over estimate limit',price:{ ...policy,maxEstimatedMicroUsd:0 } },
])('blocks $label before an HTTP request, including ordinary Harness calls',async({ price })=>{
  const { ctx,requests }=await setup(price)
  await expect(collect(ctx.llm.stream(request))).rejects.toThrow()
  expect(requests).toHaveLength(0)
})

const longContext=1_048_576
const longOutput=262_144
const longPolicy={ ...policy,maxOutputTokens:longOutput,maxEstimatedMicroUsd:2_000 }

it('dispatches a roughly 280K-token history with 262K output reserved',async()=>{
  const { ctx,requests }=await setup(longPolicy,'openrouter',{ contextWindow:longContext })
  const messages=Array.from({ length:20 },()=>({
    role:'user' as const,content:[{ type:'text' as const,text:'abcd'.repeat(14_000) }],
  }))
  await expect(collect(ctx.llm.stream({ ...request,messages,maxTokens:longOutput }))).resolves.toContainEqual(
    expect.objectContaining({ type:'text-delta',text:'OK' }),
  )
  expect(requests).toHaveLength(1)
})

it('rejects estimated input that exceeds the remaining context before dispatch',async()=>{
  const { ctx,requests }=await setup(longPolicy,'openrouter',{ contextWindow:longContext })
  const messages=[{ role:'user' as const,content:[{ type:'text' as const,text:'abcd'.repeat(longContext-longOutput) }] }]
  await expect(collect(ctx.llm.stream({ ...request,messages,maxTokens:longOutput }))).rejects.toMatchObject({
    code:'INVALID_REQUEST',message:expect.stringContaining(
      '786472 tokens, reserved output: 262144 tokens, adapter-declared context window: 1048576 tokens',
    ),
  })
  expect(requests).toHaveLength(0)
})

it('rejects absent or excessive output limits before dispatch',async()=>{
  const { ctx,requests }=await setup()
  const { maxTokens:_max,...withoutLimit }=request
  await expect(collect(ctx.llm.stream(withoutLimit))).rejects.toThrow('explicit maxTokens')
  await expect(collect(ctx.llm.stream({ ...request,maxTokens:33 }))).rejects.toThrow('explicit maxTokens')
  expect(requests).toHaveLength(0)
})

it('supplies the tariff output cap to agent requests of protected routes only',async()=>{
  const { ctx,requests }=await setup()
  const propose=(config:LlmCallConfig)=>ctx.waterfall(
    'agent/request',{ agent:{} as Agent,turn:1,step:1,signal:new AbortController().signal },()=>Promise.resolve(config),
  )
  const route={ provider:request.provider,model:request.model }
  await expect(propose(route)).resolves.toEqual({ ...route,maxTokens:32 })
  await expect(propose({ ...route,maxTokens:8 })).resolves.toEqual({ ...route,maxTokens:8 })
  await expect(propose({ ...route,maxTokens:4000 })).resolves.toEqual({ ...route,maxTokens:32 })
  await expect(propose({ ...route,model:'unpriced' })).resolves.toEqual({ ...route,model:'unpriced' })
  await expect(propose({ ...route,provider:'local' })).resolves.toEqual({ ...route,provider:'local' })
  expect(requests).toHaveLength(0)
})

it('materializes the bare web row defaults through Loader without issuing a request',async()=>{
  const { ctx,requests }=await setup(policy,'openrouter',{ bare:true })
  expect(ctx.alairaApiDrivers.status()).toHaveLength(2)
  expect(ctx.alairaApiDrivers.status().every(row=>row.configuredModels===0)).toBe(true)
  expect(requests).toHaveLength(0)
})

it('disposes a paused consumer and removes its registration through the owning fiber',async()=>{
  const { ctx }=await setup()
  const registry=ctx.alairaDrivers
  const iterator=registry.model(brandString<DriverId>('api:openrouter')).stream(request)[Symbol.asyncIterator]()
  await iterator.next()
  await ctx.fiber.dispose()
  expect(await iterator.next()).toMatchObject({ done:true })
  expect(registry.list()).toEqual([])
})

it.each(['cancel','deadline'])('classifies API bridge %s and terminates iteration',async(mode)=>{
  const { ctx,received }=await setup(policy,'openrouter',{ hold:true })
  const driver=ctx.alairaDrivers.model(brandString<DriverId>('api:openrouter'))
  const caller=new AbortController()
  using bound=deadline(caller.signal,1000,DriverError.deadlineCode)
  const pending=expect(collect(driver.stream({ ...request,signal:bound.signal })))
    .rejects.toMatchObject({ code:mode==='cancel'?'ABORTED':'TIMEOUT' })
  if(mode==='cancel'){await received;caller.abort('private caller reason')}
  await pending
  await driver.dispose()
})


it('updates the editable tariff snapshot through Loader without recreating the driver',async()=>{
  const { ctx,requests }=await setup(null)
  const entry=[...ctx.loader.entries()].find(row=>row.options.id==='api')
  if(!entry)throw new Error('Missing API config entry')
  const fiber=entry.fiber?.uid
  const runtime=entry.fiber?.runtime
  if(!runtime)throw new Error('Missing API runtime')
  expect(ApiDrivers.Config.dict?.policies?.meta.volatile).toBe(true)
  await expect(collect(ctx.llm.stream(request))).rejects.toThrow('Configure')
  await entry.update({ config:{ providers:['openrouter'],policies:{ openrouter:{ [request.model]:policy } } } })
  expect(entry.fiber?.uid).toBe(fiber)
  expect(await collect(ctx.llm.stream(request))).toContainEqual(expect.objectContaining({ type:'text-delta',text:'OK' }))
  expect(requests).toHaveLength(1)
  expect(()=>{resolveConfig(runtime,{ providers:['openrouter'],policies:{ openrouter:{
    [request.model]:{ ...policy,maxOutputTokens:-1 },
  } } })}).toThrow()
  expect(ctx.alairaApiDrivers.status()[0]?.configuredModels).toBe(1)
  await entry.update({ config:{ providers:['openrouter'],policies:{} } })
  await expect(collect(ctx.llm.stream(request))).rejects.toThrow('Configure')
  expect(requests).toHaveLength(1)
})
