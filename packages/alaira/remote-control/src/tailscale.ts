/** Local-daemon identity checks for a direct Tailscale listener; HTTP claims are never inputs. */
import { isIP } from 'node:net'
import { dirname,isAbsolute } from 'node:path'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import { brandString,type Branded } from '@deepseek-ai/dsh-brand'

/** Stable node identity reported by the local Tailscale daemon. */
export type TailscaleNodeId=Branded<'AlairaTailscaleNodeId'>
/** Explicit bounds for local CLI queries. */
export interface TailscaleQueryConfig {
  executable:string
  timeoutMs:number
  graceMs:number
  maxOutputBytes:number
}

function object(value:unknown):Record<string,unknown>{
  if(typeof value!=='object'||value===null||Array.isArray(value))throw new Error('Invalid Tailscale response')
  return value as Record<string,unknown>
}

/**
 * Admit only canonical IPv4 addresses in Tailscale's CGNAT allocation.
 * @param value - literal bind or socket address; mapped socket IPv4 is normalized.
 * @returns canonical IPv4 literal.
 * @throws when the address is not in 100.64.0.0/10; IPv6 support remains unavailable.
 */
export function tailscaleAddress(value:string):string {
  const ip=value.startsWith('::ffff:')?value.slice(7):value
  if(isIP(ip)!==4)throw new Error('Remote Control requires a Tailscale IPv4 address')
  const octets=ip.split('.').map(Number)
  const second=octets[1]
  if(octets[0]!==100||second===undefined||second<64||second>127)throw new Error('Not a Tailscale IPv4 address')
  return ip
}

/** Query the locally installed CLI through the host's managed subprocess provider. */
export class TailscaleIdentity {
  constructor(private readonly processes:SubprocessRuntime,private readonly config:TailscaleQueryConfig){
    if(!isAbsolute(config.executable))throw new Error('Tailscale executable must be an absolute trusted host path')
    for(const value of [config.timeoutMs,config.graceMs,config.maxOutputBytes]){
      if(!Number.isSafeInteger(value)||value<=0||value>2_147_483_647)throw new Error('Invalid Tailscale query bound')
    }
  }

  /**
   * Confirm a bind address belongs to this running daemon, rather than trusting its numeric range.
   * @param address - exact configured listener address.
   * @param signal - host lifetime or request cancellation.
   * @returns the checked literal address.
   */
  async localAddress(address:string,signal:AbortSignal):Promise<string>{
    const ip=tailscaleAddress(address)
    const status=object(await this.query(['status','--json'],signal))
    if(status.BackendState!=='Running'||status.TUN!==true)throw new Error('Tailscale is not running with a native interface')
    if(!Array.isArray(status.TailscaleIPs)||!status.TailscaleIPs.includes(ip))throw new Error('Bind address is not assigned to this daemon')
    return ip
  }

  /**
   * Resolve the actual socket source through the local daemon; no forwarded header is read.
   * @param address - socket.remoteAddress from the direct listener.
   * @param signal - host lifetime or request cancellation.
   * @returns stable authenticated node identity, bound to that precise host address.
   */
  async peer(address:string,signal:AbortSignal):Promise<TailscaleNodeId>{
    const ip=tailscaleAddress(address),response=object(await this.query(['whois','--json',ip],signal))
    const node=object(response.Node),id=node.StableID
    if(typeof id!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(id))throw new Error('Missing Tailscale stable node identity')
    if(!Array.isArray(node.Addresses)||!node.Addresses.includes(`${ip}/32`))throw new Error('Tailscale identity does not own socket address')
    return brandString<TailscaleNodeId>(id)
  }

  private async query(args:string[],signal:AbortSignal):Promise<unknown>{
    signal.throwIfAborted()
    const deadline=AbortSignal.timeout(this.config.timeoutMs),lifetime=AbortSignal.any([signal,deadline])
    const executable=await this.processes.resolveExecutable(this.config.executable,undefined,lifetime)
    lifetime.throwIfAborted()
    const handle=this.processes.spawn({
      argv:[executable,...args],cwd:dirname(executable),graceMs:this.config.graceMs,signal:lifetime,
      stdio:{ stdin:'ignore',stdout:{ maxBytes:this.config.maxOutputBytes },stderr:{ maxBytes:this.config.maxOutputBytes } },
    })
    try{
      const result=await handle.done
      lifetime.throwIfAborted()
      const output=handle.collected.stdout?.readFrom(0),error=handle.collected.stderr?.readFrom(0)
      if(result.exitCode!==0||result.signal!==null)throw new Error('Tailscale query failed')
      if(!output||output.lossy||error?.lossy)throw new Error('Tailscale query exceeded output bound')
      return JSON.parse(output.text) as unknown
    }finally{
      handle.terminate()
      if(!await handle.waitForExit(AbortSignal.timeout(this.config.graceMs)))throw new Error('Tailscale query range did not terminate')
    }
  }
}
