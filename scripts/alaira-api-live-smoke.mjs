/** Explicit live-provider check: synthetic prompt only, key read from stdin, no account or session export. */
import { createInterface } from 'node:readline'
import { mkdir,writeFile,mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve,join,dirname,basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '../vendor/cordis/lib/index.js'
import Loader from '../vendor/loader/lib/index.js'
import { mountRootInclude } from '../packages/boot/app-boot/lib/index.js'
import LlmRuntime,{ createUserMessage } from '../packages/llm/llm/lib/index.js'
import * as PiAi from '../packages/llm/llm-pi-ai/lib/index.js'
import Registry from '../packages/alaira/kernel-contracts/lib/index.js'
import ApiDrivers from '../packages/alaira/api-drivers/lib/index.js'
import { exerciseModelDriverContract } from '../packages/alaira/kernel-contracts/lib/types/conformance.js'
import { mountAgentLoopTestDependencies,mountAgentLoopTestHarness } from '../packages/test-support/agent-loop-testkit/lib/index.js'
import Audit from '../packages/alaira/audit/lib/index.js'
import ToolPolicy from '../packages/alaira/tool-policy/lib/index.js'
import Approval from '../packages/interaction/user-approval/lib/index.js'
import { defineTool } from '../packages/core/tools/lib/index.js'
import { Peer } from '../packages/client/connection/lib/index.js'
import { SessionId } from '../packages/core/session/lib/index.js'
import { exerciseWebProfile } from './alaira-api-web-smoke.mjs'

const output=process.argv[2]
const mode=process.argv[3]??'text'
if(!output)throw new Error('Supply an evidence output path; credentials are read from stdin, never argv')
if(!['text','tools','cancel','agent','web'].includes(mode))throw new Error('Mode must be text, tools, cancel, agent or web')
if(process.stdin.isTTY)process.stdin.setRawMode(true)
const input=createInterface({ input:process.stdin,crlfDelay:Infinity,terminal:false })
process.stdout.write('Awaiting credential on stdin (not echoed)\n')
let key
for await(const line of input){key=line.trim();break}
input.close()
if(process.stdin.isTTY)process.stdin.setRawMode(false)
process.stdin.pause()
if(!key?.startsWith('sk-or-'))throw new Error('Expected an OpenRouter credential')
const evidence={ version:1,at:new Date().toISOString(),provider:'openrouter',mode,syntheticInput:true,checks:[] }
let ctx,root
try{
  const catalogResponse=await fetch('https://openrouter.ai/api/v1/models',{ signal:AbortSignal.timeout(20_000) })
  if(!catalogResponse.ok)throw new Error(`Catalog HTTP ${catalogResponse.status}`)
  const catalog=await catalogResponse.json()
  // Free text models only; this smoke never upgrades to a paid model or auto-router.
  const candidates=catalog.data.filter(model=>model.id.endsWith(':free')&&Number(model.pricing?.prompt)===0
    &&Number(model.pricing?.completion)===0&&Number(model.pricing?.request??0)===0
    &&model.architecture?.output_modalities?.includes('text')&&model.supported_parameters?.includes('tools'))
  candidates.sort((a,b)=>a.id.localeCompare(b.id))
  if(!candidates.length)throw new Error('No explicitly free text/tool model in current catalog')
  const preferred=candidates.find(model=>/llama-3\.3/i.test(model.id))
    ??candidates.find(model=>/nemotron.*nano|qwen.*coder/i.test(model.id))??candidates[0]
  evidence.model=preferred.id
  evidence.catalog={ contextWindow:preferred.context_length,pricing:preferred.pricing,source:'https://openrouter.ai/api/v1/models' }
  const auth=await fetch('https://openrouter.ai/api/v1/key',{
    headers:{ authorization:`Bearer ${key}` },signal:AbortSignal.timeout(20_000),
  })
  evidence.checks.push({ name:'authentication',httpStatus:auth.status,passed:auth.ok })
  if(!auth.ok)throw new Error(`Authentication HTTP ${auth.status}`)
  await auth.body?.cancel()
  root=await mkdtemp(join(tmpdir(),'alaira-api-live-'))
  ctx=new Context()
  ctx.provide('credentials',{ resolve:async()=>({ value:key,source:'ephemeral-live-smoke' }) })
  if(mode==='agent')await mountAgentLoopTestDependencies(ctx)
  const policy={ inputMicroUsdPerMillion:0,outputMicroUsdPerMillion:0,maxEstimatedMicroUsd:0,
    maxOutputTokens:512,overheadTokens:128,validUntil:new Date(Date.now()+3600_000).toISOString(),source:evidence.catalog.source }
  const path=join(root,'cordis.yml')
  if(mode==='web'){
    await exerciseWebProfile({ key,model:preferred,home:root,policy,evidence })
    evidence.success=true
  }else{
  await writeFile(path,JSON.stringify([
    ...(mode==='agent'?[]:[{ id:'llm',name:'live-llm' }]),{ id:'drivers',name:'live-registry' },
    { id:'provider',name:'live-pi',config:{ providers:{ openrouter:{
      api:'openai-completions',baseURL:'https://openrouter.ai/api/v1',apiKeyEnv:'ALAIRA_LIVE_OPENROUTER',
      models:[{ id:preferred.id,contextWindow:preferred.context_length,maxTokens:512,input:['text'],reasoningEfforts:false }],
      retryPolicy:{ mode:'normal',maxRetries:0 },
      compat:{ supportsStore:false,supportsDeveloperRole:false,supportsReasoningEffort:false,maxTokensField:'max_tokens' },
    } } } },
    { id:'guard',name:'live-api',config:{ providers:['openrouter'],policies:{ openrouter:{ [preferred.id]:policy } } } },
  ]))
  ctx.baseUrl=pathToFileURL(root).href+'/'
  await ctx.plugin(Loader)
  const modules=new Map([['live-llm',LlmRuntime],['live-registry',Registry],['live-pi',PiAi],['live-api',ApiDrivers]])
  ctx.loader.internal={ version:'v2',loadCache:new Map(),import:async(name)=>{
    if(!modules.has(name))throw new Error('Unexpected smoke module')
    return modules.get(name)
  },register(){throw new Error('Unexpected hook')},getOrCreateModuleJob(){throw new Error('Unexpected module job')},
  resolveSync(){throw new Error('Unexpected resolution')},load(){throw new Error('Unexpected load')} }
  await mountRootInclude(ctx,path)
  await ctx.loader.await()
  const driver=ctx.alairaDrivers.model('api:openrouter')
  const request={ provider:'openrouter',model:preferred.id,maxTokens:96,
    messages:[{ role:'user',content:[{ type:'text',text:'Reply with the single word OK. No explanation.' }] }],
    signal:AbortSignal.timeout(60_000),
  }
  const started=performance.now()
  if(mode==='agent'){
    await ctx.plugin(Audit,{ path:join(root,'audit.sqlite'),maxRecords:100 })
    await ctx.plugin(Approval,{ policy:'ask' })
    await ctx.plugin(ToolPolicy,{ revision:'live-local-1',classes:{ echo_probe:'read-only' } })
    let calls=0,executions=0
    ctx.on('llm/stream',async function*(request,next){
      if(++calls>3)throw new Error('Live smoke request count exceeded')
      yield* next()
    },true)
    ctx.tools.register(defineTool({
      name:'echo_probe',description:'Echo the supplied value to validate a harmless local tool.',
      parameters:{ value:{ type:'string',description:'Value to echo' } },
      output:{ schema:{ type:'string' },render:(_args,value)=>[{ type:'text',text:value }] },
      execute:async(args)=>{executions++;if(args.value!=='alaira-live-ok')throw new Error('Unexpected synthetic value');return args.value},
    }))
    const harness=await mountAgentLoopTestHarness(ctx)
    const agent=await harness.create(SessionId('live-synthetic-session'),{ provider:'openrouter',model:preferred.id,maxTokens:512 })
    const peer=new Peer(ctx,{ principal:{ kind:'owner' },interactions:'none' })
    // Test-only host entry: real Peer/policy/AgentLoop, not a claim of product Gateway/UI coverage.
    await ctx.waterfall(ctx.alairaToolPolicy,'api-session/admit-prompt',agent.session.id,{
      peer,signal:request.signal,request:{ namespace:'session',method:'prompt',args:{} },service:'sessionController',
      uplink:()=>({ async *[Symbol.asyncIterator](){} }),
    },()=>Promise.resolve())
    const deadline=setTimeout(()=>agent.cancel({ kind:'hook',reason:'Live smoke deadline' }),60_000)
    try{
      agent.followup(createUserMessage({ content:[{ type:'text',text:'Call echo_probe once with value alaira-live-ok. After its result, answer DONE and do not call more tools.' }],source:{ kind:'user' } }))
      await agent.whenIdle()
    }finally{clearTimeout(deadline)}
    const facts=(await ctx.alairaAudit.read()).map(record=>record.fact)
    const passed=executions===1&&facts.some(fact=>fact.action==='echo_probe'&&fact.phase==='decision'&&fact.result==='allow')
      &&facts.some(fact=>fact.action==='echo_probe'&&fact.phase==='outcome'&&fact.result==='success')
    evidence.checks.push({ name:'live-local-agent-tool-audit',passed,modelRequests:calls,toolExecutions:executions,
      durationMs:Math.round(performance.now()-started),agentStatus:agent.status,
      audit:facts.map(({ action,phase,result,origin })=>({ action,phase,result,origin })),productGateway:false })
    if(!passed)throw new Error('Local AgentLoop tool/audit did not complete')
  }else if(mode==='tools'){
    const chunks=await exerciseModelDriverContract(driver,{
      ...request,maxTokens:512,
      messages:[{ role:'user',content:[{ type:'text',text:'Call the echo_probe tool exactly once with value="alaira-live-ok". Do not answer with text.' }] }],
      tools:[{ name:'echo_probe',description:'Harmless synthetic validation tool; echoes a supplied value.',
        parameters:{ type:'object',properties:{ value:{ type:'string',enum:['alaira-live-ok'] } },required:['value'],additionalProperties:false } }],
    })
    const calls=chunks.filter(chunk=>chunk.type==='block-end'&&chunk.block.type==='tool-call').map(chunk=>chunk.block)
    const valid=calls.length===1&&calls[0].name==='echo_probe'&&JSON.parse(calls[0].arguments).value==='alaira-live-ok'
    evidence.checks.push({ name:'live-tool-call-stream',passed:valid,callCount:calls.length,
      durationMs:Math.round(performance.now()-started),finish:chunks.find(chunk=>chunk.type==='finish')?.reason,
      toolExecuted:false,usage:chunks.filter(chunk=>chunk.type==='usage').map(chunk=>chunk.usage) })
    if(!valid)throw new Error('Live provider did not emit the requested schema-valid synthetic tool call')
  }else if(mode==='cancel'){
    const controller=new AbortController()
    const iterator=driver.stream({ ...request,maxTokens:512,
      messages:[{ role:'user',content:[{ type:'text',text:'Write an extensive numbered list of integers and their squares, starting at one.' }] }],
      signal:AbortSignal.any([controller.signal,request.signal]),
    })[Symbol.asyncIterator]()
    let received=false,cancelled=false
    try{
      const first=await iterator.next()
      received=!first.done
      controller.abort()
      try{await iterator.next()}catch{cancelled=true}
    }finally{await iterator.return?.()}
    evidence.checks.push({ name:'active-client-stream-cancellation',passed:received&&cancelled,receivedChunk:received,
      durationMs:Math.round(performance.now()-started),providerComputeStopped:'unverified' })
    if(!received||!cancelled)throw new Error('Active client stream did not reject on cancellation')
  }else{
  const chunks=await exerciseModelDriverContract(driver,request)
  const text=chunks.filter(chunk=>chunk.type==='text-delta').map(chunk=>chunk.text).join('')
  evidence.checks.push({ name:'common-model-driver-conformance',passed:true,durationMs:Math.round(performance.now()-started),
    textNonempty:text.trim().length>0,finish:chunks.find(chunk=>chunk.type==='finish')?.reason,
    usage:chunks.filter(chunk=>chunk.type==='usage').map(chunk=>chunk.usage) })
  if(!text.trim())throw new Error('Completed stream had no text output')
  const cancelled=new AbortController()
  cancelled.abort()
  let rejected=false
  try{for await(const _ of driver.stream({ ...request,signal:cancelled.signal }))void _}
  catch{rejected=true}
  evidence.checks.push({ name:'pre-cancelled-request',passed:rejected,nativeCancellation:false })
  if(!rejected)throw new Error('Pre-cancelled request was not rejected')
  }
  evidence.success=true
  }
}catch(error){
  // Do not print provider errors/request objects: third-party exceptions can contain credentials or bodies.
  evidence.success=false
  evidence.failure={ kind:error?.name??'Error',code:typeof error?.code==='string'?error.code:undefined }
  process.exitCode=1
}finally{
  if(ctx){await ctx.fiber.dispose();evidence.disposed=true}
  key=undefined
  if(root){
    if(dirname(resolve(root))!==resolve(tmpdir())||!basename(root).startsWith('alaira-api-live-'))throw new Error('Unexpected smoke temp path')
    try{await rm(root,{ recursive:true,force:true,maxRetries:3,retryDelay:300 })}
    catch{evidence.cleanupFailed=true;evidence.success=false;process.exitCode=1}
  }
  await mkdir(dirname(resolve(output)),{ recursive:true })
  await writeFile(output,JSON.stringify(evidence,null,2)+'\n')
  process.stdout.write(JSON.stringify(evidence,null,2)+'\n')
}
