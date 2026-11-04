/** Test-only client of the supported dsh web profile; never a product launcher or remote endpoint. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { createWriteStream } from 'node:fs'
import { writeFile,readFile,mkdir } from 'node:fs/promises'
import { join,resolve,dirname } from 'node:path'
import { fileURLToPath,pathToFileURL } from 'node:url'

/** Run synthetic chat/tool input through the real Gateway, controller, AgentLoop and audit. */
export async function exerciseWebProfile({ key,model,home,policy,evidence }){
  const repo=resolve(dirname(fileURLToPath(import.meta.url)),'..'),cwd=join(home,'workspace')
  await mkdir(cwd,{ recursive:true })
  const portServer=createServer()
  portServer.listen(0,'127.0.0.1')
  await once(portServer,'listening')
  const port=portServer.address().port
  await new Promise(resolve=>portServer.close(resolve))
  const origin=`http://127.0.0.1:${port}`,observer=join(home,'observer.mjs'),patch=join(home,'web.patch.yml')
  const moduleUrl=path=>pathToFileURL(join(repo,path)).href
  await writeFile(observer,`
import { writeFileSync } from 'node:fs'
import { defineTool } from ${JSON.stringify(moduleUrl('packages/core/tools/lib/index.js'))}
export const name='live-web-observer'
export const inject=['connection','webServer','tools','alairaAudit']
export function apply(ctx){
  ctx.effect(()=>{
    const stop=message=>{if(message?.type==='live-web-stop')process.emit('SIGTERM')}
    process.on('message',stop)
    return()=>process.off('message',stop)
  })
  writeFileSync(${JSON.stringify(join(home,'login.txt'))},ctx.connection.authenticatedUrl(${JSON.stringify(origin+'/')}),{mode:0o600})
  let calls=0
  ctx.on('agent/request',async(_payload,next)=>({...await next(),maxTokens:512}))
  ctx.on('llm/stream',async function*(request,next){
    if(++calls>3)throw new Error('Live web smoke request limit')
    yield* next()
  },true)
  ctx.tools.register(defineTool({name:'echo_probe',description:'Harmless validation echo. No file or command access.',
    parameters:{value:{type:'string',description:'Value to echo'}},
    output:{schema:{type:'string'},render:(_args,value)=>[{type:'text',text:value}]},
    execute:async(args)=>{if(args.value!=='alaira-live-ok')throw new Error('Unexpected value');return args.value}
  }))
  ctx.on('agent/created',({agent})=>{agent.ctx.tools.restrict({allow:['echo_probe']})})
}
`)
  const rows=[
    { id:'llm-pi-ai',config:{ providers:{ openrouter:{ api:'openai-completions',baseURL:'https://openrouter.ai/api/v1',
      apiKeyEnv:'ALAIRA_LIVE_OPENROUTER',models:[{ id:model.id,contextWindow:model.context_length,maxTokens:512,input:['text'],reasoningEfforts:false }],
      retryPolicy:{ mode:'normal',maxRetries:0 },
      compat:{ supportsStore:false,supportsDeveloperRole:false,supportsReasoningEffort:false,maxTokensField:'max_tokens' },
    } } } },
    { id:'alaira-api-drivers',config:{ providers:['openrouter'],policies:{ openrouter:{ [model.id]:policy } } } },
    { id:'agent-default-model',config:{ provider:'openrouter',model:model.id } },
    { id:'sandbox-policy',config:{ mode:'workspace-write',workspaceRoot:cwd } },
    { id:'approval',config:{ policy:'ask' } },
    { id:'workspace-controller',config:{ documentsDirectory:cwd } },
    { id:'session-log-deepseek',config:{ enabled:false } },
    ...['session-telemetry-otel','otel','plugin-package-inventory-deepseek','desktop-product-telemetry','product-analytics','session-title-llm']
      .map(id=>({ id,disabled:true })),
    { insert:[
      { id:'live-audit',name:moduleUrl('packages/alaira/audit/lib/index.js'),config:{ path:join(home,'audit.sqlite'),maxRecords:100 } },
      { id:'live-policy',name:moduleUrl('packages/alaira/tool-policy/lib/index.js'),config:{ revision:'live-web-1',classes:{ echo_probe:'read-only' } } },
      { id:'live-observer',name:pathToFileURL(observer).href },
    ] },
  ]
  await writeFile(patch,JSON.stringify(rows))
  const env={ ...process.env,DSH_HOME:home,DSH_WORKSPACE_ROOT:cwd,DSH_TELEMETRY_DISABLED:'1',DSH_TELEMETRY_MODE:'DISABLED',
    ALAIRA_LIVE_OPENROUTER:key }
  // Restrict the child credential plane to the one explicitly authorized provider.
  for(const name of Object.keys(env))if(/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(name)&&name!=='ALAIRA_LIVE_OPENROUTER')delete env[name]
  const logs=[createWriteStream(join(home,'stdout.log'),{ mode:0o600 }),createWriteStream(join(home,'stderr.log'),{ mode:0o600 })]
  await Promise.all(logs.map(log=>once(log,'open')))
  const child=spawn(process.execPath,[join(repo,'apps/cli/lib/bin.js'),'web','--patch',patch,'--host','127.0.0.1','--port',String(port),'--no-open'],{
    cwd,env,windowsHide:true,stdio:['ignore',...logs,'ipc'],
  })
  const wait=async(action,timeout)=>{
    const deadline=Date.now()+timeout
    let last
    do{
      assert.equal(child.exitCode,null,'Profile exited before completion')
      try{return await action()}catch(error){last=error}
      await new Promise(resolve=>setTimeout(resolve,300))
    }while(Date.now()<deadline)
    throw last
  }
  let cookie
  try{
    evidence.webStage='browser-authentication'
    cookie=await wait(async()=>{
      const login=await readFile(join(home,'login.txt'),'utf8')
      assert.equal(new URL(login).origin,origin)
      const response=await fetch(login,{ redirect:'manual',signal:AbortSignal.timeout(3000) })
      const value=response.headers.getSetCookie().map(row=>row.split(';')[0]).join('; ')
      assert(value)
      return value
    },60_000)
    evidence.webStage='anonymous-denial'
    const anon=await fetch(origin+'/api/alaira/local-models',{ signal:AbortSignal.timeout(3000) })
    assert.equal(anon.status,401)
    const rpc=async(method,request)=>{
      evidence.webStage=method
      const response=await fetch(origin+'/api/'+method,{
        method:'POST',headers:{ cookie,'content-type':'application/json' },
        body:JSON.stringify({ type:'client-request',rpcId:crypto.randomUUID(),method,payload:{ args:{ request } } }),
        signal:AbortSignal.timeout(15_000),
      })
      const value=await response.json()
      if(value.result?.ok!==true)evidence.rpcFailure={ method,code:value.result?.error?.code }
      assert.equal(value.result?.ok,true,`RPC failed: ${method}`)
      return value.result.value
    }
    const { sessionId }=await rpc('session/create',{ cwd })
    await rpc('session/selectModel',{ sessionId,provider:'openrouter',model:model.id })
    const start=performance.now()
    await rpc('session/prompt',{ sessionId,requestId:crypto.randomUUID(),mode:'queue',clientTimeZone:'America/Costa_Rica',
      content:[{ type:'text',text:'Call echo_probe once with value alaira-live-ok. After the tool result answer DONE, without any further tools.' }] })
    const page=await wait(async()=>{
      const projection=await rpc('session/projections',{ sessionId })
      const page=await rpc('session/page',{ address:{ kind:'session',sessionId },throughSeq:projection.asOfSeq,maxMessages:30 })
      assert(page.records.some(row=>row.event?.type==='turn/end'),'Turn not complete')
      assert(page.records.some(row=>row.event?.type==='assistant/message'&&row.event.data.message.content
        .some(block=>block.type==='text'&&block.text.trim())),'Missing final assistant text')
      return page
    },90_000)
    evidence.webStage='audit-readback'
    // Host-owned SQLite readback is independent of the HTTP response's success.
    const { DatabaseSync }=await import('node:sqlite')
    const db=new DatabaseSync(join(home,'audit.sqlite'),{ readOnly:true })
    try{
      const facts=db.prepare('SELECT record FROM audit_records ORDER BY sequence').all().map(row=>JSON.parse(row.record).fact)
      assert(facts.some(fact=>fact.action==='session-admission'&&fact.result==='allow'),'No admitted session audit')
      assert.equal(facts.filter(fact=>fact.action==='echo_probe'&&fact.phase==='outcome'&&fact.result==='success').length,1)
      evidence.webAudit=facts.map(({ action,phase,result,origin })=>({ action,phase,result,origin }))
    }
    finally{db.close()}
    evidence.checks.push({ name:'shipped-web-gateway-session-tool',passed:true,anonymousStatus:anon.status,
      durationMs:Math.round(performance.now()-start),pageRecordCount:page.records.length,browserInteraction:false })
    evidence.webStage='completed'
  }catch(error){
    evidence.webFailure={ kind:error.name,assertion:error.code==='ERR_ASSERTION'?String(error.message).split('\n')[0]:undefined }
    throw error
  }finally{
    if(child.exitCode===null){
      child.send({ type:'live-web-stop' })
      try{await once(child,'exit',{ signal:AbortSignal.timeout(15_000) })}
      catch{
        child.kill()
        await once(child,'exit',{ signal:AbortSignal.timeout(5000) })
        evidence.webHostForcedStop=true
      }
    }
    assert.equal(child.exitCode,0,'Web profile shutdown failed')
    await Promise.all(logs.map(log=>new Promise(resolve=>log.end(resolve))))
    evidence.webHostExited=true
  }
}
