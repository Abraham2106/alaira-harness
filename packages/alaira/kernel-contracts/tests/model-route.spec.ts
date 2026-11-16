/** Shared runtime and middleware are real; adapters below are synthetic, not native engine evidence. */
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime,{ LlmAdapter,isAgentLoopRequest,markAgentLoopRequest,type GenerateOptions,type StreamChunk } from '@deepseek-ai/dsh-llm'
import { brandString } from '@deepseek-ai/dsh-brand'
import { deadline } from '@deepseek-ai/dsh-timeout'
import { expect,it,onTestFinished,vi } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import Registry,{ DriverError,type DriverAuditRecord,type DriverAuditSink,type DriverId,type DriverRunId } from '../src/index.ts'
import { RoutedModelDriver } from '../src/model-route.ts'
import { exerciseModelDriverContract } from '../src/conformance.ts'

async function setup(provider='alaira-ollama',adapter?:LlmAdapter){
  const ctx=new Context()
  onTestFinished(async()=>{await ctx.fiber.dispose()})
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(Registry)
  const discovery=vi.fn(),native=vi.fn(),middleware=vi.fn()
  class Adapter extends LlmAdapter {
    override listModels(route:string){discovery();return Promise.resolve([{ provider:route,id:'fixture',name:'Fixture' }])}
    override resolveModel(route:string,id:string){return Promise.resolve({ provider:route,id,name:'Fixture' })}
    async *stream(request:GenerateOptions):AsyncIterable<StreamChunk>{
      native(request)
      yield { type:'finish',reason:{ kind:'stop' } }
    }
  }
  ctx.llm.registerAdapter([provider],adapter??new Adapter())
  ctx.on('llm/stream',async function*(request,next){middleware(request);yield* next()})
  const close=vi.fn(()=>Promise.resolve())
  const driver=new RoutedModelDriver({
    apiVersion:1,id:brandString<DriverId>(provider),kind:'model',tools:'declarative',
    implementation:{ name:'synthetic-route',version:'1' },
  },provider,ctx.llm,close)
  const request:GenerateOptions={ provider,model:'fixture',messages:[] }
  return { ctx,driver,close,discovery,native,middleware,request }
}

it.each(['alaira-ollama','alaira-qvac','alaira-lmstudio'])('publishes %s cold and preserves the common protocol and runtime middleware',async(provider)=>{
  const f=await setup(provider),remove=f.ctx.alairaDrivers.registerModel(f.driver)
  expect(f.ctx.alairaDrivers.list()).toMatchObject([{ metadata:{ kind:'model',id:provider },disposing:false }])
  expect(f.discovery).not.toHaveBeenCalled()
  expect(f.native).not.toHaveBeenCalled()
  await exerciseModelDriverContract(f.driver,f.request)
  expect(f.middleware).toHaveBeenCalledOnce()
  expect(f.native).toHaveBeenCalledOnce()
  await remove()
  expect(f.close).toHaveBeenCalledOnce()
  expect(f.ctx.alairaDrivers.list()).toEqual([])
})

it('rejects cross-provider routing without resolving or dispatching another adapter',async()=>{
  const f=await setup()
  await expect(f.driver.listModels('other')).rejects.toMatchObject({ code:'INVALID_REQUEST' })
  await expect(f.driver.resolveModel('other','fixture')).rejects.toMatchObject({ code:'INVALID_REQUEST' })
  expect(()=>{f.driver.stream({ ...f.request,provider:'other' })}).toThrow('route')
  expect(f.discovery).not.toHaveBeenCalled()
  expect(f.native).not.toHaveBeenCalled()
  await f.driver.dispose()
})

it('resolves native model identity only through its registered provider route',async()=>{
  const f=await setup(),identity=vi.fn(async()=>({ source:'manifest-sha256' as const,engine:'ollama',digest:'a'.repeat(64) }))
  const driver=new RoutedModelDriver(f.driver.metadata,'alaira-ollama',f.ctx.llm,f.close,undefined,identity)
  await expect(driver.resolveNativeModelIdentity('alaira-ollama','fixture')).resolves.toEqual({
    source:'manifest-sha256',engine:'ollama',digest:'a'.repeat(64),
  })
  await expect(driver.resolveNativeModelIdentity('other','fixture')).rejects.toMatchObject({ code:'INVALID_REQUEST' })
  expect(identity).toHaveBeenCalledOnce()
  await driver.dispose()
})

it('preserves a frozen loop request identity without mutating the caller envelope',async()=>{
  const f=await setup(),request=Object.freeze(markAgentLoopRequest({ ...f.request }))
  for await(const _chunk of f.driver.stream(request)){}
  const forwarded=f.native.mock.calls[0]?.[0] as GenerateOptions
  expect(forwarded).not.toBe(request)
  expect(Object.isFrozen(forwarded)).toBe(true)
  expect(isAgentLoopRequest(forwarded)).toBe(true)
  expect(request.signal).toBeUndefined()
  await f.driver.dispose()
})

it.each(['cancel','deadline'])('classifies %s and closes the owned iterator before native cleanup',async(mode)=>{
  const started=Promise.withResolvers<undefined>(),events:string[]=[]
  class Held extends LlmAdapter {
    override resolveModel(provider:string,id:string){return Promise.resolve({ provider,id,name:id })}
    async *stream(request:GenerateOptions):AsyncIterable<StreamChunk>{
      try{
        started.resolve(undefined)
        await new Promise<void>((resolve)=>{
          request.signal?.addEventListener('abort',()=>{resolve()},{ once:true })
          if(request.signal?.aborted)resolve()
        })
        yield { type:'finish',reason:{ kind:'stop' } }
      }finally{events.push('native-finished')}
    }
  }
  const f=await setup('alaira-ollama',new Held())
  f.close.mockImplementation(()=>{events.push('owner-close');return Promise.resolve()})
  const controller=new AbortController()
  using timeout=deadline(controller.signal,1000,DriverError.deadlineCode)
  const operation=(async()=>{for await(const _chunk of f.driver.stream({ ...f.request,signal:timeout.signal })){} })()
  const outcome=expect(operation).rejects.toMatchObject({ code:mode==='cancel'?'ABORTED':'TIMEOUT' })
  await started.promise
  if(mode==='cancel')controller.abort('private caller reason')
  await outcome
  await f.driver.dispose()
  expect(events).toEqual(['native-finished','owner-close'])
})

it('closes admission synchronously, contains reentrant disposal and rejects cached iterators',async()=>{
  const f=await setup(),iterator=f.driver.stream(f.request)[Symbol.asyncIterator]()
  f.close.mockImplementation(()=>{
    expect(f.driver.dispose()).toBe(closing)
    expect(()=>{f.driver.stream(f.request)}).toThrow('closed')
    return Promise.resolve()
  })
  const closing=f.driver.dispose()
  expect(f.driver.dispose()).toBe(closing)
  await closing
  await expect(iterator.next()).rejects.toMatchObject({ code:'UNAVAILABLE' })
  expect(f.close).toHaveBeenCalledOnce()
})

it('retains a failed resource cleanup and leaves the registry identity unavailable',async()=>{
  const f=await setup(),remove=f.ctx.alairaDrivers.registerModel(f.driver)
  f.close.mockRejectedValue(new Error('synthetic release failure'))
  await expect(remove()).rejects.toThrow('release failure')
  await expect(remove()).rejects.toThrow('release failure')
  expect(()=>{f.ctx.alairaDrivers.model(brandString<DriverId>(f.request.provider))}).toThrow('unavailable')
  expect(f.close).toHaveBeenCalledOnce()
})

it('does not certify a provider-aborted completion as successful conformance',async()=>{
  class Cancelled extends LlmAdapter {
    override listModels(provider:string){return Promise.resolve([{ provider,id:'fixture',name:'Fixture' }])}
    override resolveModel(provider:string,id:string){return Promise.resolve({ provider,id,name:id })}
    async *stream():AsyncIterable<StreamChunk>{
      yield { type:'finish',reason:{ kind:'aborted',failure:{ code:'ABORTED',message:'Synthetic provider cancellation' } } }
    }
  }
  const f=await setup('alaira-qvac',new Cancelled())
  await expect(exerciseModelDriverContract(f.driver,f.request)).rejects.toThrow('cancellation')
  await f.driver.dispose()
})

it('rejects a cancelled request before entering middleware or native dispatch',async()=>{
  const f=await setup(),controller=new AbortController()
  controller.abort('private reason')
  await expect((async()=>{for await(const _chunk of f.driver.stream({ ...f.request,signal:controller.signal })){} })())
    .rejects.toMatchObject({ code:'ABORTED' })
  expect(f.middleware).not.toHaveBeenCalled()
  expect(f.native).not.toHaveBeenCalled()
  await f.driver.dispose()
})

it.each([['apiVersion',2],['kind','agent']] as const)('rejects invalid JavaScript provider metadata %s before publishing',async(field,value)=>{
  const f=await setup()
  Reflect.set(f.driver.metadata,field,value)
  expect(()=>{f.ctx.alairaDrivers.registerModel(f.driver)}).toThrow('version or role')
  expect(f.ctx.alairaDrivers.list()).toEqual([])
  expect(f.native).not.toHaveBeenCalled()
  await f.driver.dispose()
})

it('commits driver audit usage and latency after streamed completion',async()=>{
  const records:DriverAuditRecord[]=[],sink:DriverAuditSink={
    envelope:{ runId:brandString<DriverRunId>('fixture-run'),sessionId:SessionId('fixture-session'),origin:'evaluation' },
    append:async (row)=>{records.push(structuredClone(row))},
  }
  const bind=async(adapter:LlmAdapter)=>{
    const f=await setup('alaira-ollama',adapter)
    const driver=new RoutedModelDriver(f.driver.metadata,'alaira-ollama',f.ctx.llm,f.close,sink)
    const request={ ...f.request,sessionId:SessionId('fixture-session') }
    for await(const _chunk of driver.stream(request)){}
    await driver.dispose()
    return records.at(-1)
  }
  class UsageStream extends LlmAdapter {
    async *stream():AsyncIterable<StreamChunk>{
      yield { type:'usage',usage:{ inputTokens:10,outputTokens:4 } }
      yield { type:'finish',reason:{ kind:'stop' } }
    }
  }
  class PlainStream extends LlmAdapter {
    async *stream():AsyncIterable<StreamChunk>{yield { type:'finish',reason:{ kind:'stop' } }}
  }
  expect(await bind(new UsageStream())).toMatchObject({
    phase:'completed',native:{ engine:'synthetic-route',version:'1' },
    usage:{ inputTokens:10,outputTokens:4,latencyMs:expect.any(Number) },
  })
  expect(await bind(new PlainStream())).toMatchObject({ phase:'completed',native:{ version:'1' } })
  expect(records.at(-1)?.usage).toBeUndefined()
})
