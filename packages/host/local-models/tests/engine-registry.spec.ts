/** Synthetic lifecycle observations; hardware conformance has independent native evidence. */
import { expect, it, vi } from 'vitest'
import { LocalEngineRegistry, type EngineState, type LocalEngineDriver } from '../src/engine-registry.ts'
import { LocalEngineScheduler } from '../src/engine-scheduler.ts'

function engine(provider:string,events:string[]){
  let state:EngineState['state']='unloaded'
  const unload=vi.fn(async()=>{events.push(`unload:${provider}`);state='unloaded'})
  const load=vi.fn(async()=>{events.push(`load:${provider}`);state='ready'})
  const driver:LocalEngineDriver={
    provider,unload,load,state:async()=>({ state }),residents:async()=>state==='unloaded'?[]:['same'],
  }
  return { driver,load,unload,setState:(value:EngineState['state'])=>{state=value} }
}

it('discovers without loading and confirms release before switching engines',async()=>{
  const events:string[]=[],first=engine('first',events),second=engine('second',events)
  const registry=new LocalEngineRegistry(new LocalEngineScheduler())
  registry.register(first.driver);registry.register(second.driver)
  expect(await registry.residents()).toEqual([])
  expect(events).toEqual([])
  await registry.load({ provider:'first',model:'same' })
  events.length=0
  await registry.load({ provider:'second',model:'same' })
  expect(events).toEqual(['unload:first','load:second'])
  expect(await registry.state({ provider:'second',model:'same' }))
    .toMatchObject({ state:'ready',source:'driver',observedAt:expect.any(Number) })
})

it('blocks a replacement when release remains unknown instead of loading another engine',async()=>{
  const events:string[]=[],first=engine('first',events),second=engine('second',events)
  first.setState('ready')
  first.unload.mockImplementation(async()=>{first.setState('unknown')})
  const registry=new LocalEngineRegistry(new LocalEngineScheduler())
  registry.register(first.driver);registry.register(second.driver)
  await expect(registry.load({ provider:'second',model:'same' })).rejects.toThrow('confirm model release')
  expect(second.load).not.toHaveBeenCalled()
  expect(await registry.state({ provider:'first',model:'same' })).toMatchObject({ state:'unknown' })
})

it('rechecks supersession after queueing and keeps alias normalization inside the engine',async()=>{
  const scheduler=new LocalEngineScheduler(),native=engine('local',[])
  const registry=new LocalEngineRegistry(scheduler)
  registry.register({ ...native.driver,canonicalModel:model=>model.replace(/:latest$/,'') })
  expect(registry.matches({ provider:'local',model:'same' },{ provider:'local',model:'same:latest' })).toBe(true)
  const release=await scheduler.acquire()
  let current=true
  const pending=registry.load({ provider:'local',model:'same' },()=>current)
  current=false;release()
  await pending
  expect(native.load).not.toHaveBeenCalled()
})
