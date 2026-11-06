/** Optional execution backend; verifiers still inspect data without executing it. */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import type { IsolatedResult, IsolationConfig } from './types.ts'

interface Reply { code:number|null;stdout:string;interruption:IsolatedResult['interruption'] }

/** Executes candidate scripts in pinned disposable containers, never in the host shell. */
export class DockerEvaluationRunner {
  private readonly config:Readonly<IsolationConfig>
  constructor(config:IsolationConfig){
    if(!isAbsolute(config.executable)||!/^sha256:[a-f0-9]{64}$/.test(config.image)){
      throw new Error('Isolation requires an absolute Docker executable and immutable local image ID')
    }
    this.config=Object.freeze({ ...config })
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
    const image=await this.command(['image','inspect','--format','{{.Id}}',this.config.image],'',signal,10000)
    if(signal?.aborted||image.code!==0||image.stdout.trim()!==this.config.image){
      return { status:signal?.aborted?'cancelled':'unsupported',stdout:'',exitCode:null,container:null,cleanupConfirmed:true,interruption:signal?.aborted?'cancelled':null }
    }
    const name='alaira-eval-'+randomUUID()
    await reserve?.(name)
    let container:string|null=null,reply:Reply|undefined,failed=false,cleanupConfirmed=false
    try{
      const create=await this.command([
        'create','--pull=never','--name',name,'--label','alaira.evaluation='+name,
        '--network=none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges:true',
        '--user=65534:65534','--pids-limit=64','--memory=256m','--memory-swap=256m','--cpus=1',
        '--ipc=private','--restart=no','--no-healthcheck','--log-driver=none',
        '--tmpfs','/work:rw,noexec,nosuid,nodev,size=64m,mode=1777',
        '--tmpfs','/tmp:rw,noexec,nosuid,nodev,size=16m,mode=1777',
        '--env','HOME=/tmp','--workdir=/work','--interactive','--entrypoint=/bin/sh',this.config.image,'-s',
      ],'',signal,15000)
      if(create.code!==0)return await this.unknownCreation(name)
      container=create.stdout.trim()
      if(!/^[a-f0-9]{64}$/.test(container))return await this.unknownCreation(name)
      // Read back daemon enforcement before sending any candidate code.
      if(!await this.confined(container,name))throw new Error('Container confinement was not applied')
      signal?.throwIfAborted()
      reply=await this.command(['start','--attach','--interactive',container],script,signal,timeoutMs)
    }catch{failed=true}
    finally{
      if(container&&/^[a-f0-9]{64}$/.test(container)){
        cleanupConfirmed=(await this.command(['rm','--force','--volumes',container],'',undefined,15000)).code===0
      }
    }
    return {
      status:!cleanupConfirmed?'quarantined':signal?.aborted||reply?.interruption==='cancelled'?'cancelled':failed||reply?.interruption||reply?.code!==0?'failed':'completed',
      stdout:reply?.stdout??'',exitCode:reply?.code??null,container,cleanupConfirmed,interruption:signal?.aborted?'cancelled':reply?.interruption??null,
    }
  }

  private async unknownCreation(name:string):Promise<IsolatedResult>{
    // An interrupted create RPC may finish later. Do not infer absence from an inspect timeout.
    const inspected=await this.command(['inspect','--format','{{index .Config.Labels "alaira.evaluation"}}',name],'',undefined,10000)
    if(inspected.code===0&&inspected.stdout.trim()===name){
      await this.command(['rm','--force','--volumes',name],'',undefined,15000)
    }
    return { status:'quarantined',stdout:'',exitCode:null,container:name,cleanupConfirmed:false,interruption:null }
  }

  private async confined(id:string,name:string):Promise<boolean>{
    const inspected=await this.command(['inspect',id],'',undefined,10000)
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
    return !!entry&&!!host&&entry.Id===id&&entry.Image===this.config.image&&entry.Config.User==='65534:65534'
      &&entry.Config.Labels['alaira.evaluation']===name&&entry.Mounts.every(mount=>mount.Type==='tmpfs')
      &&host.NetworkMode==='none'&&host.ReadonlyRootfs&&!host.Privileged&&host.CapDrop.includes('ALL')
      &&host.SecurityOpt.includes('no-new-privileges:true')&&host.PidsLimit===64
      &&host.Memory===268435456&&host.MemorySwap===268435456&&host.NanoCpus===1000000000
      &&host.PidMode!=='host'&&host.IpcMode==='private'
      &&!host.Devices?.length&&!host.DeviceRequests?.length&&!host.Binds?.length&&!host.VolumesFrom?.length
  }

  private command(args:string[],input:string,signal:AbortSignal|undefined,timeout:number):Promise<Reply>{
    return new Promise((resolve)=>{
      const endpoint=process.platform==='win32'?'npipe:////./pipe/dockerDesktopLinuxEngine':'unix:///var/run/docker.sock'
      const child=spawn(this.config.executable,['--host',endpoint,...args],{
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
}
