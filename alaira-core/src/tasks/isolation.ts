/** Optional execution backend; verifiers still inspect data without executing it. */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { isAbsolute, posix } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { workContainerPath } from './path.ts'
import type { EvaluationWorkspaceSession } from './evaluation-session.ts'
import { NativeEvaluationSession } from './native-workspace.ts'
import type { IsolatedResult, IsolationConfig } from './types.ts'

interface Reply { code:number|null;stdout:string;interruption:IsolatedResult['interruption'] }

function shellQuote(value:string):string{
  return `'${value.replace(/'/g, '\'"\'"\'')}'`
}

function dockerInvoke(executable:string,args:string[],input:string,signal:AbortSignal|undefined,timeout:number):Promise<Reply>{
  return new Promise((resolve)=>{
    const endpoint=process.platform==='win32'?'npipe:////./pipe/dockerDesktopLinuxEngine':'unix:///var/run/docker.sock'
    const child=spawn(executable,['--host',endpoint,...args],{
      windowsHide:true,stdio:['pipe','pipe','pipe'],env:{ ...(process.env.SystemRoot?{ SystemRoot:process.env.SystemRoot }:{}) },
    })
    const decoder=new StringDecoder('utf8')
    let stdout='',bytes=0,outputBytes=0,interruption:IsolatedResult['interruption']=null,force:ReturnType<typeof setTimeout>|undefined
    const stop=(reason:NonNullable<IsolatedResult['interruption']>)=>{
      if(interruption)return
      interruption=reason;child.kill();force=setTimeout(()=>{child.kill('SIGKILL')},2000)
    }
    const abort=()=>{stop('cancelled')},timer=setTimeout(()=>{stop('deadline')},timeout)
    signal?.addEventListener('abort',abort,{ once:true })
    if(signal?.aborted)abort()
    child.stdout.on('data',(data:Buffer)=>{
      bytes+=data.length
      if(bytes>1048576){stop('output-limit');return}
      const text=decoder.write(data)
      outputBytes+=Buffer.byteLength(text)
      if(outputBytes>1048576){stop('output-limit');return}
      stdout+=text
    })
    child.stderr.on('data',(data:Buffer)=>{bytes+=data.length;if(bytes>1048576)stop('output-limit')})
    child.stdin.on('error',()=>{})
    child.stdin.end(input)
    child.on('error',()=>{})
    child.once('close',(code)=>{
      clearTimeout(timer);clearTimeout(force);signal?.removeEventListener('abort',abort)
      const tail=decoder.end()
      if(outputBytes+Buffer.byteLength(tail)<=1048576)stdout+=tail
      else interruption='output-limit'
      resolve({ code,stdout,interruption })
    })
  })
}

async function inspectImage(config:IsolationConfig,signal?:AbortSignal):Promise<boolean>{
  const image=await dockerInvoke(config.executable,['image','inspect','--format','{{.Id}}',config.image],'',signal,10000)
  return !signal?.aborted&&image.code===0&&image.stdout.trim()===config.image
}

async function confinedBackend(config:IsolationConfig,id:string,name:string):Promise<boolean>{
  const inspected=await dockerInvoke(config.executable,['inspect',id],'',undefined,10000)
  if(inspected.code!==0)return false
  const entries=JSON.parse(inspected.stdout) as Array<{
    Id:string
    Image:string
    Config:{ User:string;Labels:Record<string,string> }
    Mounts:Array<{ Type:string }>
    HostConfig:{
      NetworkMode:string
      ReadonlyRootfs:boolean
      Privileged:boolean
      CapDrop:string[]
      SecurityOpt:string[]
      PidsLimit:number
      Memory:number
      MemorySwap:number
      NanoCpus:number
      PidMode:string
      IpcMode:string
      Devices:unknown[]|null
      DeviceRequests:unknown[]|null
      Binds:unknown[]|null
      VolumesFrom:unknown[]|null
    }
  }>
  const entry=entries[0],host=entry?.HostConfig
  return !!entry&&!!host&&entry.Id===id&&entry.Image===config.image&&entry.Config.User==='65534:65534'
    &&entry.Config.Labels['alaira.evaluation']===name&&entry.Mounts.every(mount=>mount.Type==='tmpfs')
    &&host.NetworkMode==='none'&&host.ReadonlyRootfs&&!host.Privileged&&host.CapDrop.includes('ALL')
    &&host.SecurityOpt.includes('no-new-privileges:true')&&host.PidsLimit===64
    &&host.Memory===268435456&&host.MemorySwap===268435456&&host.NanoCpus===1000000000
    &&host.PidMode!=='host'&&host.IpcMode==='private'
    &&!host.Devices?.length&&!host.DeviceRequests?.length&&!host.Binds?.length&&!host.VolumesFrom?.length
}

const createArgs=(name:string)=>[
  'create','--pull=never','--name',name,'--label','alaira.evaluation='+name,
  '--network=none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges:true',
  '--user=65534:65534','--pids-limit=64','--memory=256m','--memory-swap=256m','--cpus=1',
  '--ipc=private','--restart=no','--no-healthcheck','--log-driver=none',
  '--tmpfs','/work:rw,noexec,nosuid,nodev,size=64m,mode=1777',
  '--tmpfs','/tmp:rw,noexec,nosuid,nodev,size=16m,mode=1777',
  '--env','HOME=/tmp','--workdir=/work',
]

function validateConfig(config:IsolationConfig):void{
  if(!isAbsolute(config.executable)||!/^sha256:[a-f0-9]{64}$/.test(config.image)){
    throw new Error('Isolation requires an absolute Docker executable and immutable local image ID')
  }
}

/** One task-scoped container that keeps `/work` across multiple confined exec calls. */
export class DockerEvaluationSession implements EvaluationWorkspaceSession {
  private closed=false
  private constructor(private readonly config:Readonly<IsolationConfig>,private readonly container:string){}

  /** Open a confined session and seed read-only fixture files into `/work`. */
  static async open(
    config:IsolationConfig,fixtures:Readonly<Record<string,string>>,signal?:AbortSignal,reserve?:(name:string)=>void|Promise<void>,
  ):Promise<DockerEvaluationSession>{
    validateConfig(config)
    if(!await inspectImage(config,signal))throw new Error('Evaluation workspace is unsupported')
    const name='alaira-eval-'+randomUUID()
    await reserve?.(name)
    const create=await dockerInvoke(config.executable,[
      ...createArgs(name),'--entrypoint=/bin/sh',config.image,'-c','exec sleep infinity',
    ],'',signal,15000)
    if(create.code!==0||!/^[a-f0-9]{64}$/.test(create.stdout.trim())){
      await DockerEvaluationSession.scrubUnknownCreate(config,name)
      throw new Error('Evaluation workspace is unsupported')
    }
    const container=create.stdout.trim()
    const session=new DockerEvaluationSession(Object.freeze({ ...config }),container)
    try{
      if(!await confinedBackend(config,container,name))throw new Error('Evaluation workspace confinement was not applied')
      const started=await dockerInvoke(config.executable,['start',container],'',signal,15000)
      if(started.code!==0)throw new Error('Evaluation workspace failed to start')
      signal?.throwIfAborted()
      for(const [path,text] of Object.entries(fixtures))await session.writeFile(path,text,signal)
      return session
    }catch(error){
      const cleanup=await session.close()
      if(!cleanup.cleanupConfirmed)throw new AggregateError([error],'Evaluation workspace cleanup was not confirmed')
      throw error
    }
  }

  private static async scrubUnknownCreate(config:IsolationConfig,name:string):Promise<void>{
    const inspected=await dockerInvoke(config.executable,['inspect','--format','{{index .Config.Labels "alaira.evaluation"}}',name],'',undefined,10000)
    if(inspected.code===0&&inspected.stdout.trim()===name){
      await dockerInvoke(config.executable,['rm','--force','--volumes',name],'',undefined,15000)
    }
  }

  /** Host-side Docker stdio process specification with the SDK's isolated home and native-loader settings. */
  sdkStdioProcess(executable:string,args:readonly string[]):{ command:string;args:string[];env:NodeJS.ProcessEnv }{
    if(this.closed)throw new Error('Evaluation workspace session is closed')
    if(!posix.isAbsolute(executable)||executable.includes('\0')||args.some(arg=>arg.includes('\0'))){
      throw new Error('Invalid confined executable or arguments')
    }
    const endpoint=process.platform==='win32'?'npipe:////./pipe/dockerDesktopLinuxEngine':'unix:///var/run/docker.sock'
    return {
      command:this.config.executable,
      args:['--host',endpoint,'exec','-i','--workdir','/work','--env','DSH_HOME=/tmp/dsh',
        '--env','NARB_DISABLE_NATIVE_CACHE=1',this.container,executable,...args],
      env:{ ...(process.env.SystemRoot?{ SystemRoot:process.env.SystemRoot }:{}) },
    }
  }

  /** Execute a shell script in the pinned session; paths must stay under `/work`. */
  async exec(script:string,signal?:AbortSignal,timeoutMs=30000):Promise<Omit<IsolatedResult,'container'|'cleanupConfirmed'>>{
    if(this.closed)throw new Error('Evaluation workspace session is closed')
    if(typeof script!=='string'||Buffer.byteLength(script)>65536||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000){
      throw new Error('Invalid isolated execution limits')
    }
    if(signal?.aborted)return { status:'cancelled',stdout:'',exitCode:null,interruption:'cancelled' }
    const reply=await dockerInvoke(this.config.executable,['exec','-i','--workdir','/work',this.container,'/bin/sh','-s'],script,signal,timeoutMs)
    return {
      status:signal?.aborted||reply.interruption==='cancelled'?'cancelled':reply.interruption||reply.code!==0?'failed':'completed',
      stdout:reply.stdout,exitCode:reply.code,interruption:signal?.aborted?'cancelled':reply.interruption??null,
    }
  }

  async readFile(path:string,signal?:AbortSignal):Promise<string|undefined>{
    const target=workContainerPath(path)
    const result=await this.exec(`set -eu
TARGET=${shellQuote(target)}
if [ ! -f "$TARGET" ]; then exit 3; fi
cat "$TARGET"
`,signal,10000)
    if(result.status==='cancelled')signal?.throwIfAborted()
    if(result.exitCode===3)return undefined
    if(result.status!=='completed'||result.exitCode!==0)throw new Error('Evaluation workspace read failed')
    return result.stdout
  }

  async writeFile(path:string,text:string,signal?:AbortSignal):Promise<void>{
    const target=workContainerPath(path)
    const payload=Buffer.from(text,'utf8').toString('base64')
    const result=await this.exec(`set -eu
TARGET=${shellQuote(target)}
B64=${shellQuote(payload)}
mkdir -p "$(dirname "$TARGET")"
printf '%s' "$B64" | base64 -d > "$TARGET"
`,signal,30000)
    if(result.status!=='completed'||result.exitCode!==0)throw new Error('Evaluation workspace write failed')
  }

  async close():Promise<{ cleanupConfirmed:boolean;container?:string }>{
    if(this.closed)return { cleanupConfirmed:true }
    const cleanupConfirmed=(await dockerInvoke(this.config.executable,['rm','--force','--volumes',this.container],'',undefined,15000)).code===0
    if(cleanupConfirmed)this.closed=true
    return { cleanupConfirmed,container:this.container }
  }
}

/** Executes candidate scripts in pinned disposable containers, never in the host shell. */
export class DockerEvaluationRunner {
  private readonly config:Readonly<IsolationConfig>
  /** Host configuration included in evaluator identity; contains no credentials. */
  get executionIdentity(): Readonly<IsolationConfig> { return this.config }
  constructor(config:IsolationConfig){
    validateConfig(config)
    this.config=Object.freeze({ ...config })
  }

  /** Open a workspace for file and Git tools. Docker when the image is present; otherwise native map. */
  async openSession(
    fixtures:Readonly<Record<string,string>>,signal?:AbortSignal,reserve?:(name:string)=>void|Promise<void>,
  ):Promise<EvaluationWorkspaceSession>{
    if(await inspectImage(this.config,signal)){
      return DockerEvaluationSession.open(this.config,fixtures,signal,reserve)
    }
    signal?.throwIfAborted()
    return NativeEvaluationSession.open(fixtures)
  }

  /** Execute a script without host mounts, credentials, network or GPU access.
   * @param script Container shell input; never interpreted by the host or as Docker options.
   * @param signal Cancellation is followed by removal of the exact owned container.
   * @param timeoutMs Deadline from 1 to 120000 milliseconds; cleanup has an independent bounded grace.
   * @param reserve Host callback durably records the range identity before creation; rejection prevents dispatch.
   * @returns Actual output and exit; uncertain cleanup quarantines instead of releasing ownership.
   */
  async run(script:string,signal?:AbortSignal,timeoutMs=30000,reserve?:(name:string)=>void|Promise<void>):Promise<IsolatedResult>{
    if(typeof script!=='string'||Buffer.byteLength(script)>65536||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000){
      throw new Error('Invalid isolated execution limits')
    }
    if(signal?.aborted)return { status:'cancelled',stdout:'',exitCode:null,container:null,cleanupConfirmed:true,interruption:'cancelled' }
    if(!await inspectImage(this.config,signal)){
      return { status:signal?.aborted?'cancelled':'unsupported',stdout:'',exitCode:null,container:null,cleanupConfirmed:true,interruption:signal?.aborted?'cancelled':null }
    }
    const name='alaira-eval-'+randomUUID()
    await reserve?.(name)
    let container:string|null=null,reply:Reply|undefined,failed=false,cleanupConfirmed=false
    try{
      const create=await dockerInvoke(this.config.executable,[
        ...createArgs(name),'--interactive','--entrypoint=/bin/sh',this.config.image,'-s',
      ],'',signal,15000)
      if(create.code!==0)return await this.unknownCreation(name)
      container=create.stdout.trim()
      if(!/^[a-f0-9]{64}$/.test(container))return await this.unknownCreation(name)
      if(!await confinedBackend(this.config,container,name))throw new Error('Container confinement was not applied')
      signal?.throwIfAborted()
      reply=await dockerInvoke(this.config.executable,['start','--attach','--interactive',container],script,signal,timeoutMs)
    }catch{failed=true}
    finally{
      if(container&&/^[a-f0-9]{64}$/.test(container)){
        cleanupConfirmed=(await dockerInvoke(this.config.executable,['rm','--force','--volumes',container],'',undefined,15000)).code===0
      }
    }
    return {
      status:!cleanupConfirmed?'quarantined':signal?.aborted||reply?.interruption==='cancelled'?'cancelled':failed||reply?.interruption||reply?.code!==0?'failed':'completed',
      stdout:reply?.stdout??'',exitCode:reply?.code??null,container,cleanupConfirmed,interruption:signal?.aborted?'cancelled':reply?.interruption??null,
    }
  }

  private async unknownCreation(name:string):Promise<IsolatedResult>{
    const inspected=await dockerInvoke(this.config.executable,['inspect','--format','{{index .Config.Labels "alaira.evaluation"}}',name],'',undefined,10000)
    if(inspected.code===0&&inspected.stdout.trim()===name){
      await dockerInvoke(this.config.executable,['rm','--force','--volumes',name],'',undefined,15000)
    }
    return { status:'quarantined',stdout:'',exitCode:null,container:name,cleanupConfirmed:false,interruption:null }
  }
}
