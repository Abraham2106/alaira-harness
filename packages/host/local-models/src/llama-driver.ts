/** llama.cpp-specific lifecycle projection; chat and registry do not interpret native properties. */
import type { ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { LocalEngineDriver, EngineState } from './engine-registry.ts'
import type { LlamaCppPool } from './llama-pool.ts'
import type { LlamaCppAdapter } from './llama-adapter.ts'

/**
 * Reuse the existing native pool and preparation owner on the common lifecycle port.
 * @param pool Owned native process pool.
 * @param adapter Existing preparation and supersession owner, using the shared scheduler.
 * @param model Published model bridge, when available; no native operation runs here.
 * @returns Lifecycle projection; disposal remains with the existing pool/model owner.
 */
export function llamaEngine(pool:LlamaCppPool,adapter:LlamaCppAdapter,model?:ModelDriver):LocalEngineDriver{
  return {
    provider:'alaira-llamacpp',...(model?{ model }:{}),
    state:async(id):Promise<EngineState>=>{
      const native=await pool.modelStatus(id)
      if(!native)return { state:'unloaded',source:'owner' }
      const error=native.error?{ error:native.error }:{}
      switch(native.residency){
        case 'unloaded':case 'loading':case 'ready':case 'sleeping':case 'unloading':case 'error':
          return {
            state:native.residency,...error,
            source:native.contextWindowSource==='unavailable'?'unavailable':native.contextWindowSource==='native'?'native':'owner',
          }
        default:return { state:'unknown',source:'unavailable',...error }
      }
    },
    load:id=>adapter.prepare(id),prepare:(id,priority)=>adapter.prepare(id,priority),
    cancelPreparation:(id)=>{adapter.cancelPreparation(id)},
    unload:id=>pool.stop(id),residents:()=>Promise.resolve(pool.residentModels),resize:maximum=>pool.resize(maximum),
  }
}
