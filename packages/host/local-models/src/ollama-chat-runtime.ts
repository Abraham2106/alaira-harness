/** Explicit Ollama residency uses the native running-model inventory, never a saved ready flag. */
import type { OllamaLifecycle } from './engines.ts'
import { object } from './catalog.ts'

const OLLAMA='http://127.0.0.1:11434'

/** Deployment bounds shared with the existing Ollama provider configuration. */
export interface OllamaChatOptions { contextWindow:number;idleSeconds:number;startupTimeoutMs:number;pinnedGpuName?:string }
/** Native residency snapshot safe for authenticated UI consumers. */
export interface OllamaChatState { state:'unloaded'|'loading'|'unloading'|'ready'|'error';canSend:boolean;model:string;contextWindow?:number;vramBytes?:number;loadMs?:number;manifestSha256?:string;error?:string }
interface RunningModel { name:string;digest?:string;contextWindow?:number;vramBytes:number }

function canonical(model:string):string{return model.lastIndexOf(':')>model.lastIndexOf('/')?model:`${model}:latest`}
function validModel(model:string):void{if(!model||model.length>512||/[\u0000-\u001f]/.test(model))throw new Error('A valid installed Ollama model is required')}

/** Keep native load/unload atomic; the caller also serializes these operations against generation. */
export class OllamaChatRuntime {
  private queue:Promise<void>=Promise.resolve()
  private readonly changes=new Map<string,'loading'|'unloading'>()
  private readonly errors=new Map<string,string>()
  private readonly ownedModels=new Set<string>()
  private readonly nativeLoads=new Map<string,{ digest:string;milliseconds:number }>()
  constructor(private readonly lifecycle:OllamaLifecycle,private readonly options:OllamaChatOptions){
    if(!Number.isInteger(options.contextWindow)||options.contextWindow<128||options.contextWindow>131072||!Number.isInteger(options.idleSeconds)||options.idleSeconds<1||!Number.isInteger(options.startupTimeoutMs)||options.startupTimeoutMs<1000)throw new Error('Invalid Ollama chat policy')
  }

  private async exclusive<T>(action:()=>Promise<T>):Promise<T>{
    const before=this.queue;let release!:()=>void
    this.queue=new Promise<void>((resolve)=>{release=resolve})
    await before
    try{return await action()}finally{release()}
  }

  private async call(path:string,body?:object):Promise<Record<string,unknown>>{
    const response=await fetch(`${OLLAMA}${path}`,{ ...(body?{ method:'POST',headers:{ 'Content-Type':'application/json' },body:JSON.stringify(body) }:{}),signal:AbortSignal.timeout(this.options.startupTimeoutMs),redirect:'error' })
    const result=object(await response.json())
    if(!response.ok||result.error)throw new Error(String(result.error??`Ollama HTTP ${response.status}`))
    return result
  }

  private async running():Promise<RunningModel[]>{
    const result=await this.call('/api/ps')
    if(!Array.isArray(result.models))throw new Error('Ollama returned an invalid running-model inventory')
    return result.models.map((value)=>{
      const row=object(value);const name=typeof row.name==='string'?row.name:row.model
      if(typeof name!=='string'||typeof row.size_vram!=='number'||!Number.isFinite(row.size_vram)||row.size_vram<0)throw new Error('Ollama returned invalid running-model memory data')
      if(row.context_length!==undefined&&(typeof row.context_length!=='number'||!Number.isSafeInteger(row.context_length)||row.context_length<=0))throw new Error('Ollama returned invalid running-model context data')
      return { name,...(typeof row.digest==='string'?{ digest:row.digest }:{}),...(typeof row.context_length==='number'?{ contextWindow:row.context_length }:{}),vramBytes:row.size_vram }
    })
  }

  /** Enumerate names reported by the actual Ollama process without waking a model.
   * @returns Native resident names; a stopped server has no residents.
   */
  async residents():Promise<string[]>{if(!await this.lifecycle.running()){if((await this.lifecycle.status()).ownedProcess)throw new Error('The owned Ollama server is not responding; its model memory cannot be confirmed');return []};return (await this.running()).map(row=>row.name)}

  /** Query one model's actual residency, including transient controlled changes.
   * @param model Installed Ollama model name, optionally without the latest tag.
   * @returns Native state; inventory failures are errors rather than a fabricated ready state.
   */
  async state(model:string):Promise<OllamaChatState>{
    validModel(model);const key=canonical(model),changing=this.changes.get(key)
    if(changing)return { model,state:changing,canSend:false }
    try{
      const available=await this.lifecycle.running(),server=await this.lifecycle.status()
      if(!available&&server.ownedProcess)throw new Error('The owned Ollama server is not responding; its model memory cannot be confirmed')
      if(available&&this.options.pinnedGpuName&&this.options.pinnedGpuName!=='auto'&&!server.ownedProcess)throw new Error('Restart Ollama from Alaira to enforce the selected NVIDIA GPU')
      const actual=available?(await this.running()).find(row=>canonical(row.name)===key):undefined
      if(actual){
        const measured=this.nativeLoads.get(key)
        return { model,state:'ready',canSend:true,...(actual.contextWindow===undefined?{}:{ contextWindow:actual.contextWindow }),vramBytes:actual.vramBytes,...(actual.digest?{ manifestSha256:actual.digest }:{}),...(measured&&measured.digest===actual.digest?{ loadMs:measured.milliseconds }:{}) }
      }
      this.nativeLoads.delete(key)
      const error=this.errors.get(key)
      return { model,state:error?'error':'unloaded',canSend:false,...(error?{ error }:{}) }
    }catch(error){return { model,state:'error',canSend:false,error:error instanceof Error?error.message:String(error) }}
  }

  /** Load a local model and wait for it to appear in the native inventory.
   * @param model Installed model id; cloud-backed models are rejected.
   * @returns Actual ready state after native allocation.
   */
  async load(model:string):Promise<OllamaChatState>{
    validModel(model)
    return this.exclusive<OllamaChatState>(async()=>{
      const key=canonical(model);this.changes.set(key,'loading');this.errors.delete(key)
      try{
        const server=await this.lifecycle.start()
        if(this.options.pinnedGpuName&&this.options.pinnedGpuName!=='auto'&&!server.ownedProcess)throw new Error('Ollama is running outside Alaira. Stop that server and start Ollama from Alaira to enforce the selected NVIDIA GPU.')
        const metadata=await this.call('/api/show',{ model })
        if(metadata.remote_host||metadata.remote_model||/(?:^|[:/-])cloud(?:$|[:/-])/i.test(model))throw new Error('Cloud-backed Ollama models are excluded from local loading')
        const facts=object(metadata.model_info)
        const declared=Object.entries(facts).find(([name,value])=>name.endsWith('.context_length')&&typeof value==='number'&&value>0)?.[1]
        const context=typeof declared==='number'?Math.min(this.options.contextWindow,declared):this.options.contextWindow
        const prepare=()=>this.call('/api/generate',{ model,prompt:'',stream:false,keep_alive:`${this.options.idleSeconds}s`,options:{ num_ctx:context } })
        let loaded:Record<string,unknown>
        try{loaded=await prepare()}catch(error){
          // One same-device retry for a failed CUDA runner initialization, never OOM or CPU fallback.
          if(!(error instanceof Error)||!error.message.includes('CUDA error: shared object initialization failed')||(await this.running()).some(row=>canonical(row.name)===key))throw error
          loaded=await prepare()
        }
        const actual=(await this.running()).find(row=>canonical(row.name)===key)
        if(!actual)throw new Error('Ollama completed loading but the model is absent from its running inventory')
        this.ownedModels.add(key)
        if(this.options.pinnedGpuName&&this.options.pinnedGpuName!=='auto'&&actual.vramBytes===0){await this.call('/api/generate',{ model,stream:false,keep_alive:0 });this.ownedModels.delete(key);throw new Error('Ollama did not place model memory on the selected NVIDIA GPU. Free GPU memory and retry Load.')}
        const loadMs=typeof loaded.load_duration==='number'&&Number.isFinite(loaded.load_duration)&&loaded.load_duration>=0?loaded.load_duration/1e6:undefined
        this.nativeLoads.delete(key)
        if(actual.digest&&loadMs!==undefined)this.nativeLoads.set(key,{ digest:actual.digest,milliseconds:loadMs })
        return { model,state:'ready',canSend:true,...(actual.contextWindow===undefined?{}:{ contextWindow:actual.contextWindow }),vramBytes:actual.vramBytes,...(loadMs===undefined?{}:{ loadMs }) }
      }catch(error){this.errors.set(key,error instanceof Error?error.message:String(error));throw error}
      finally{this.changes.delete(key)}
    })
  }

  /** Unload one selected model, or all models loaded by this controller when omitted.
   * @param model Optional selected model name; omission preserves unrelated external models.
   * @returns Fulfillment only after the native inventory confirms absence.
   */
  async unload(model?:string):Promise<void>{
    if(model!==undefined)validModel(model)
    return this.exclusive(async()=>{
      const targets=model===undefined?[...this.ownedModels]:[canonical(model)]
      for(const key of targets){
        this.changes.set(key,'unloading')
        try{
          const available=await this.lifecycle.running()
          if(!available&&(await this.lifecycle.status()).ownedProcess)throw new Error('The owned Ollama server is not responding; Unload could not confirm memory release')
          if(available){
            const resident=(await this.running()).find(row=>canonical(row.name)===key)
            if(resident){
              await this.call('/api/generate',{ model:resident.name,stream:false,keep_alive:0 })
              const deadline=Date.now()+this.options.startupTimeoutMs
              while((await this.running()).some(row=>canonical(row.name)===key)){
                if(Date.now()>=deadline)throw new Error('Ollama still reports the model in memory; Unload did not complete')
                await new Promise(resolve=>setTimeout(resolve,100))
              }
            }
          }
          this.ownedModels.delete(key);this.nativeLoads.delete(key);this.errors.delete(key)
        }catch(error){this.errors.set(key,error instanceof Error?error.message:String(error));throw error}
        finally{this.changes.delete(key)}
      }
    })
  }
}
