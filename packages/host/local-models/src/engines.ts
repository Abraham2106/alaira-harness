import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { access, mkdir } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)
/** Select one NVIDIA device by name and return its stable UUID.
 * @param inventory nvidia-smi CSV containing name and UUID.
 * @param name Exact GPU name requested by the deployment.
 * @returns A unique NVIDIA UUID, or throws instead of choosing an integrated GPU.
 */
export function ollamaGpuId(inventory:string,name:string):string {
  const matches=inventory.trim().split(/\r?\n/).map(line=>line.split(',').map(value=>value.trim())).filter(row=>row[0]===name&&/^GPU-[a-f0-9-]+$/i.test(row[1]??''))
  if(matches.length!==1)throw new Error(`The requested NVIDIA GPU is unavailable or ambiguous: ${name}`)
  const match=matches[0]
  const gpuId=match?.[1]
  if(!gpuId)throw new Error(`The requested NVIDIA GPU is unavailable or ambiguous: ${name}`)
  return gpuId
}
/** Use an absolute OLLAMA_MODELS directory in place. Otherwise keep blobs under the selected model folder. */
export function ollamaModelsDirectory(modelsRoot: string, env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.OLLAMA_MODELS
  if (typeof configured === 'string' && isAbsolute(configured) && !configured.startsWith('\\\\') && !configured.startsWith('//')) return configured
  return join(modelsRoot, 'ollama')
}
/** Ask Ollama whether a blob digest is already stored. Undefined means this server cannot answer. */
export async function ollamaBlobPresent(baseURL: string, sha256: string, fetcher: typeof fetch = fetch): Promise<boolean | undefined> {
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error('Invalid blob digest')
  const response = await fetcher(`${baseURL}/api/blobs/sha256:${sha256}`, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(15000) })
  if (response.status === 200) return true
  if (response.status === 404) return false
  if (response.status === 405 || response.status === 501) return undefined
  throw new Error(`Ollama blob lookup HTTP ${response.status}`)
}
/** Own only the process this plugin launches; never terminate a user's server. */
export class OllamaLifecycle {
  private owned: ChildProcess | undefined
  private starting: Promise<{ ownedProcess:boolean;alreadyRunning:boolean }> | undefined
  private installing: Promise<{ alreadyInstalled?:boolean;installed?:boolean;method?:string;source?:string;package?:string }> | undefined
  private installController: AbortController | undefined
  private installPid: number | undefined
  private installChild:ChildProcess|undefined
  private installation:{ status:'idle'|'installing'|'completed'|'cancelled'|'failed';error?:string }={ status:'idle' }
  private closed=false
  constructor(
    private readonly root: () => string,
    private readonly baseURL: string,
    private readonly options?:{
      directory:string
      gpuName:string
      contextLength?:number
    },
  ) {}
  async running() {try {const response=await fetch(`${this.baseURL}/api/version`,{ signal:AbortSignal.timeout(1500),redirect:'error' });return response.ok}catch(error){void error;return false}}
  async executable(): Promise<string|null> {
    if(this.options){const portable=join(this.options.directory,'ollama.exe');try{await access(portable);return portable}catch(error){if(!(error&&typeof error==='object'&&'code'in error&&error.code==='ENOENT'))throw error}}
    try {await execute('ollama',['--version'],{ timeout:5000,windowsHide:true });return 'ollama'}catch(error){void error}
    const local=process.env['LOCALAPPDATA']
    if(local) for(const path of [join(local,'Programs','Ollama','ollama.exe'),join(local,'Ollama','ollama.exe')]) {try{await access(path);return path}catch(error){void error}}
    return null
  }
  async status() {return { installed:await this.executable()!==null,ownedProcess:this.owned?.exitCode===null,processId:this.owned?.exitCode===null?this.owned.pid:null,installMethod:process.platform==='win32'?'winget':'manual',installation:this.installation }}
  async start() {
    if(this.closed)throw new Error('Local engine manager is shutting down')
    if(this.starting)return this.starting
    this.starting=(async()=>{
      if(await this.running()) return { ownedProcess:this.owned?.exitCode===null,alreadyRunning:true }
      const executable=await this.executable();if(!executable) throw new Error('Install Ollama before starting its local server')
      if(this.closed)throw new Error('Local engine manager is shutting down')
      let gpuEnvironment:NodeJS.ProcessEnv={}
      if(this.options&&this.options.gpuName!=='auto'){
        const inventory=await execute('nvidia-smi',['--query-gpu=name,uuid','--format=csv,noheader'],{ timeout:5000,windowsHide:true })
        gpuEnvironment={ CUDA_VISIBLE_DEVICES:ollamaGpuId(inventory.stdout,this.options.gpuName),ROCR_VISIBLE_DEVICES:'-1',OLLAMA_VULKAN:'0',GGML_VK_VISIBLE_DEVICES:'-1' }
      }
      const models=ollamaModelsDirectory(this.root());await mkdir(models,{ recursive:true })
      const contextLength=this.options?.contextLength
      // Chat uses Ollama's default context. Load passes the same window, so the runner is not recreated on the first message.
      const contextEnvironment=contextLength?{ OLLAMA_CONTEXT_LENGTH:String(contextLength) }:{}
      const child=spawn(executable,['serve'],{ windowsHide:true,stdio:'ignore',env:{ ...process.env,...gpuEnvironment,...contextEnvironment,OLLAMA_HOST:'127.0.0.1:11434',OLLAMA_MODELS:models,OLLAMA_NO_CLOUD:'1' } })
      this.owned=child
      let failure:Error|undefined;child.once('error',(error)=>{failure=error})
      for(let attempt=0;attempt<100;attempt++) {
        if(failure) throw failure
        if(child.exitCode!==null) throw new Error(`Ollama exited before readiness (${child.exitCode})`)
        if(await this.running()) return { ownedProcess:true,alreadyRunning:false }
        await new Promise(resolve=>setTimeout(resolve,100))
      }
      child.kill();throw new Error('Ollama did not become ready; owned process stopped')
    })()
    try{return await this.starting}finally{this.starting=undefined}
  }
  async stop() {
    if(!this.owned || this.owned.exitCode!==null) throw new Error('Ollama is not owned by this application; stop it using its own application')
    this.owned.kill();this.owned=undefined;return { ok:true }
  }
  async install() {
    if(this.closed)throw new Error('Local engine manager is shutting down')
    if(this.installing)return this.installing
    if(await this.executable()) return { alreadyInstalled:true }
    if(this.closed)throw new Error('Local engine manager is shutting down')
    if(this.installing)return this.installing
    if(process.platform!=='win32') throw new Error('Automatic install is available on Windows; use the official Ollama installer on this platform')
    // Windows Package Manager verifies the installer against its manifest hash.
    // Do not bypass installer hash/security checks or acquire admin elevation.
    this.installController=new AbortController();this.installation={ status:'installing' }
    const controller=this.installController
    this.installing=(async()=>{
      const operation=execute('winget',['install','--id','Ollama.Ollama','--exact','--source','winget','--scope','user','--silent','--disable-interactivity','--accept-source-agreements','--accept-package-agreements'],{ windowsHide:true,timeout:900_000,maxBuffer:1024*1024,signal:controller.signal })
      this.installPid=operation.child.pid
      this.installChild=operation.child
      await operation
      if(!await this.executable()) throw new Error('Installer finished but the Ollama executable was not found')
      return { installed:true,method:'winget',source:'winget',package:'Ollama.Ollama' }
    })()
    try{const result=await this.installing;this.installation={ status:'completed' };return result}
    catch(error){this.installation={ status:controller.signal.aborted||this.installation.status==='cancelled'?'cancelled':'failed',error:error instanceof Error?error.message:String(error) };throw error}
    finally{this.installing=undefined;this.installController=undefined;this.installPid=undefined;this.installChild=undefined}
  }
  /** Cancel only the installation process tree launched by this instance. */
  async cancelInstall(){
    if(!this.installing||!this.installController)throw new Error('No app-owned engine installation is active')
    const operation=this.installing;const controller=this.installController
    const child=this.installChild
    this.installation={ status:'cancelled' }
    if(process.platform==='win32'&&this.installPid) {
      try{await execute('taskkill',['/PID',String(this.installPid),'/T','/F'],{ windowsHide:true,timeout:15000 })}
      catch(error){if(child?.exitCode===null&&child.signalCode===null){controller.abort();throw new Error(`Could not stop the owned installer: ${String(error)}`)}}
    }
    controller.abort();await operation.catch((error)=>{void error /* Cancellation is reported by installation status. */})
    return { cancelled:true,notice:'Installation cancellation does not roll back an installer that already committed. Refresh engine detection before retrying.' }
  }
  async dispose(){
    this.closed=true
    if(this.owned?.exitCode===null)this.owned.kill()
    this.owned=undefined
    if(this.installing)await this.cancelInstall()
    await this.starting?.catch((error)=>{void error /* Shutdown owns the start cancellation. */})
  }
}
