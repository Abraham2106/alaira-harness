/** Synthetic CLI responses exercise the process boundary; these are not recorded Tailscale evidence. */
import type { SubprocessRuntime,SubprocessHandle,SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import { expect,it,vi } from 'vitest'
import { TailscaleIdentity,tailscaleAddress } from '../src/tailscale.ts'

function fixture(value:unknown,options:{ lossy?:boolean;exit?:number;quiescent?:boolean }={}){
  const wait=vi.fn(async()=>options.quiescent??true),terminate=vi.fn()
  let spec:SubprocessSpawnSpec|undefined
  const handle:SubprocessHandle={
    stdin:undefined,stdout:undefined,stderr:undefined,control:undefined,
    collected:{ stdout:{ readFrom:()=>({ text:JSON.stringify(value),nextOffset:1,lossy:options.lossy??false }) } },
    done:Promise.resolve({ exitCode:options.exit??0,signal:null }),terminate,waitForExit:wait,
  }
  const processes={
    resolveExecutable:vi.fn(async(path:string)=>path),
    spawn:vi.fn((value:SubprocessSpawnSpec)=>{spec=value;return handle}),
  }
  const identity=new TailscaleIdentity(processes as unknown as SubprocessRuntime,{
    executable:process.execPath,timeoutMs:1000,graceMs:100,maxOutputBytes:4096,
  })
  return { identity,processes,terminate,wait,spec:()=>spec,signal:new AbortController().signal }
}

it('requires a running native daemon to confirm its own assigned bind address',async()=>{
  const f=fixture({ BackendState:'Running',TUN:true,TailscaleIPs:['100.64.1.2'] })
  expect(await f.identity.localAddress('100.64.1.2',f.signal)).toBe('100.64.1.2')
  expect(f.spec()?.argv).toEqual([process.execPath,'status','--json'])
  expect(f.spec()?.stdio).toEqual({ stdin:'ignore',stdout:{ maxBytes:4096 },stderr:{ maxBytes:4096 } })
  expect(f.terminate).toHaveBeenCalledOnce()
  expect(f.wait).toHaveBeenCalledOnce()
  await expect(f.identity.localAddress('100.64.1.3',f.signal)).rejects.toThrow('not assigned')
  for(const status of [
    { BackendState:'NeedsLogin',TUN:true,TailscaleIPs:['100.64.1.2'] },
    { BackendState:'Running',TUN:false,TailscaleIPs:['100.64.1.2'] },
  ]){
    const bad=fixture(status)
    await expect(bad.identity.localAddress('100.64.1.2',bad.signal)).rejects.toThrow('native interface')
  }
})

it('binds whois identity to the socket IP and accepts no hostname, broad prefix or claimed node',async()=>{
  const f=fixture({ Node:{ StableID:'node-synthetic',Addresses:['100.64.1.8/32'] } })
  expect(await f.identity.peer('::ffff:100.64.1.8',f.signal)).toBe('node-synthetic')
  expect(f.spec()?.argv).toEqual([process.execPath,'whois','--json','100.64.1.8'])
  for(const node of [
    { StableID:'node-synthetic',Addresses:['100.64.0.0/10'] },
    { StableID:'node-synthetic',Addresses:['100.64.1.9/32'] },
    { StableID:'',Addresses:['100.64.1.8/32'] },
  ]){
    const bad=fixture({ Node:node })
    await expect(bad.identity.peer('100.64.1.8',bad.signal)).rejects.toThrow()
  }
  for(const address of ['127.0.0.1','0.0.0.0','192.168.0.1','100.63.1.2','100.128.1.2','host.tailnet.ts.net','100.064.1.2']){
    expect(()=>tailscaleAddress(address)).toThrow()
  }
})

it('rejects truncated/nonzero/unreaped queries and pre-cancellation without dispatch',async()=>{
  for(const options of [{ lossy:true },{ exit:1 },{ quiescent:false }]){
    const f=fixture({},options)
    await expect(f.identity.peer('100.64.1.8',f.signal)).rejects.toThrow()
    expect(f.terminate).toHaveBeenCalledOnce()
    expect(f.wait).toHaveBeenCalledOnce()
  }
  const f=fixture({}),cancel=new AbortController()
  cancel.abort()
  await expect(f.identity.peer('100.64.1.8',cancel.signal)).rejects.toThrow()
  expect(f.processes.spawn).not.toHaveBeenCalled()
})

it('passes an active deadline to the managed range and awaits its termination after cancellation',async()=>{
  const f=fixture({}),controller=new AbortController()
  f.processes.spawn.mockImplementationOnce((spec)=>{
    const done=new Promise<{ exitCode:number;signal:null }>((resolve)=>{
      spec.signal?.addEventListener('abort',()=>resolve({ exitCode:1,signal:null }),{ once:true })
    })
    controller.abort(new Error('Synthetic request cancelled'))
    return {
      stdin:undefined,stdout:undefined,stderr:undefined,control:undefined,collected:{},
      done,terminate:f.terminate,waitForExit:f.wait,
    }
  })
  await expect(f.identity.peer('100.64.1.8',controller.signal)).rejects.toThrow('Synthetic request cancelled')
  expect(f.terminate).toHaveBeenCalledOnce()
  expect(f.wait).toHaveBeenCalledOnce()
})
