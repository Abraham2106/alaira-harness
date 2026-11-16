/** Test-only client of the supported dsh web profile; never a product launcher or remote endpoint. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { createWriteStream } from 'node:fs'
import { writeFile,readFile,mkdir } from 'node:fs/promises'
import { join,resolve,dirname } from 'node:path'
import { fileURLToPath,pathToFileURL } from 'node:url'

/** Run chat/tool input through the supported Gateway, controller, AgentLoop and audit.
 * Test-owned patches and afterChecks extend the same temporary profile; authentication is not bypassed.
 * The total model request bound defaults to three and cannot exceed five, including added native checks.
 */
export async function exerciseWebProfile({ key,model,home,policy,evidence,synthetic=false,contextPolicy=false,restoreContext=false,patchRows=[],afterChecks,maxModelRequests=3,catalogEvaluation=false,skipChatSmoke=false,childEnv={} }){
  const maxBound=catalogEvaluation?120:5
  assert(Number.isSafeInteger(maxModelRequests)&&maxModelRequests>=1&&maxModelRequests<=maxBound,'Invalid smoke request bound')
  assert(!contextPolicy||synthetic,'Context profile smoke only supports the offline synthetic provider')
  assert(!restoreContext||contextPolicy,'Restoration requires the context fixture')
  const repo=resolve(dirname(fileURLToPath(import.meta.url)),'..'),cwd=join(home,'workspace')
  await mkdir(cwd,{ recursive:true })
  const provider=synthetic?'checkpoint-api':'openrouter'
  const contextLimits={maxInputBytes:2_000_000,maxEstimatedInputTokens:100_000,maxOutputTokens:64}
  const contextOverlay={version:1,id:'checkpoint-context',revision:1,source:'synthetic-fixture',provider,model:model.id,limits:contextLimits}
  if(synthetic)await writeFile(join(cwd,'probe.txt'),'alaira-local-ok')
  const portServer=createServer()
  portServer.listen(0,'127.0.0.1')
  await once(portServer,'listening')
  const port=portServer.address().port
  await new Promise(resolve=>portServer.close(resolve))
  const origin=`http://127.0.0.1:${port}`,observer=join(home,'observer.mjs'),patch=synthetic?join(home,'profiles','web','cordis.patch.yml'):join(home,'web.patch.yml')
  const moduleUrl=path=>pathToFileURL(join(repo,path)).href
  await writeFile(observer,`
import { writeFileSync } from 'node:fs'
import { defineTool } from ${JSON.stringify(moduleUrl('packages/core/tools/lib/index.js'))}
export const name='live-web-observer'
export const inject=['connection','webServer','tools','alairaAudit','llm']
export async function apply(ctx){
  ctx.effect(()=>{
    const stop=message=>{if(message?.type==='live-web-stop')process.emit('SIGTERM')}
    process.on('message',stop)
    return()=>process.off('message',stop)
  })
  writeFileSync(${JSON.stringify(join(home,'login.txt'))},ctx.connection.authenticatedUrl(${JSON.stringify(origin+'/')}),{mode:0o600})
  ${synthetic?`
  class FixtureAdapter extends (await import(${JSON.stringify(moduleUrl('packages/llm/llm/lib/index.js'))})).LlmAdapter {
    listModels(provider){return Promise.resolve([{provider,id:'synthetic-model',name:'Synthetic checkpoint model',context:{contextWindow:65536}}])}
    resolveModel(provider,model){return Promise.resolve({provider,id:model,name:model,context:{contextWindow:65536}})}
    async *stream(request){
      ${contextPolicy?`this.outputs??=[];this.outputs.push(request.maxTokens);writeFileSync(${JSON.stringify(join(home,'context-outputs.json'))},JSON.stringify(this.outputs))`:''}
      const turn=this.turn=(this.turn??0)+1
      if(turn<=2){
        yield {type:'block-start',index:0,blockType:'tool-call'}
        yield {type:'block-end',index:0,block:{type:'tool-call',id:'local-'+turn,
          name:turn===1?'read':'echo_probe',arguments:JSON.stringify(turn===1?{file_path:'probe.txt'}:{value:'alaira-live-ok'})}}
        yield {type:'finish',reason:{kind:'tool-calls'}}
      }else{
        yield {type:'block-start',index:0,blockType:'text'}
        yield {type:'block-end',index:0,block:{type:'text',text:'DONE'}}
        yield {type:'finish',reason:{kind:'stop'}}
      }
    }
  }
  ctx.effect(()=>ctx.llm.registerAdapter(['checkpoint-api'],new FixtureAdapter()))
  `:''}
  let calls=0
  ctx.on('agent/request',async(_payload,next)=>({...await next(),maxTokens:512}))
  ctx.on('llm/stream',async function*(request,next){
    if(++calls>${maxModelRequests})throw new Error('Live web smoke request limit')
    yield* next()
  },true)
  ctx.tools.register(defineTool({name:'echo_probe',description:'Harmless validation echo. No file or command access.',
    parameters:{value:{type:'string',description:'Value to echo'}},
    output:{schema:{type:'string'},render:(_args,value)=>[{type:'text',text:value}]},
    execute:async(args)=>{if(args.value!=='alaira-live-ok')throw new Error('Unexpected value');return args.value}
  }))
  ctx.on('agent/created',({agent})=>{
    ${synthetic?`writeFileSync(${JSON.stringify(join(home,'tool-names.json'))},JSON.stringify(ctx.tools.schemas(agent).map(tool=>tool.name)))`:''}
    agent.ctx.tools.restrict({allow:${JSON.stringify(synthetic?['read','echo_probe']:['echo_probe'])}})
  })
}
`)
  const profileAudit=patchRows.find(row=>row.id==='alaira-audit')
  const rows=[
    ...synthetic?[]:[{ id:'llm-pi-ai',config:{ providers:{ openrouter:{ api:'openai-completions',baseURL:'https://openrouter.ai/api/v1',
      apiKeyEnv:'ALAIRA_LIVE_OPENROUTER',models:[{ id:model.id,contextWindow:model.context_length,maxTokens:512,input:['text'],reasoningEfforts:false }],
      retryPolicy:{ mode:'normal',maxRetries:0 },
      compat:{ supportsStore:false,supportsDeveloperRole:false,supportsReasoningEffort:false,maxTokensField:'max_tokens' },
    } } } }],
    { id:'alaira-api-drivers',config:{ providers:[provider],policies:synthetic?{}:{ [provider]:{ [model.id]:policy } } } },
    { id:'agent-default-model',config:{ provider,model:model.id } },
    { id:'sandbox-policy',config:{ mode:'workspace-write',workspaceRoot:cwd } },
    { id:'approval',config:{ policy:'ask' } },
    { id:'workspace-controller',config:{ documentsDirectory:cwd } },
    { id:'session-log-deepseek',config:{ enabled:false } },
    ...['session-telemetry-otel','otel','plugin-package-inventory-deepseek','desktop-product-telemetry','product-analytics','session-title-llm']
      .map(id=>({ id,disabled:true })),
    ...synthetic?[
      { id:'alaira-audit',disabled:false },
      { id:'alaira-tool-policy',disabled:false },
      { insert:[
        ...contextPolicy?[{id:'context-policy',name:moduleUrl('packages/alaira/context-policy/lib/index.js'),config:{deployment:contextLimits,overlays:[contextOverlay]}}]:[],
        { id:'live-observer',name:pathToFileURL(observer).href },
      ] },
    ]:[
    { insert:[
      ...profileAudit?[]:[{ id:'live-audit',name:moduleUrl('packages/alaira/audit/lib/index.js'),config:{ path:join(home,'audit.sqlite'),maxRecords:100 } }],
      { id:'live-policy',name:moduleUrl('packages/alaira/tool-policy/lib/index.js'),config:{ revision:'live-web-1',classes:{ echo_probe:'read-only' } } },
      { id:'live-observer',name:pathToFileURL(observer).href },
    ] },
    ],
  ]
  rows.push(...patchRows)
  await mkdir(dirname(patch),{recursive:true})
  if(!restoreContext)await writeFile(patch,JSON.stringify(rows))
  else assert((await readFile(patch,'utf8')).includes('checkpoint-context'),'Missing saved context profile')
  const env={ ...process.env,...childEnv,DSH_HOME:home,DSH_WORKSPACE_ROOT:cwd,DSH_TELEMETRY_DISABLED:'1',DSH_TELEMETRY_MODE:'DISABLED',
    ALAIRA_LIVE_OPENROUTER:key }
  // Restrict the child credential plane to the one explicitly authorized provider.
  for(const name of Object.keys(env))if(/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(name)&&name!=='ALAIRA_LIVE_OPENROUTER')delete env[name]
  const logs=[createWriteStream(join(home,'stdout.log'),{ mode:0o600 }),createWriteStream(join(home,'stderr.log'),{ mode:0o600 })]
  await Promise.all(logs.map(log=>once(log,'open')))
  const child=spawn(process.execPath,[join(repo,'apps/cli/lib/bin.js'),'web',...synthetic?[]:['--patch',patch],'--host','127.0.0.1','--port',String(port),'--no-open'],{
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
    const rpc=async(method,request,raw=false)=>{
      evidence.webStage=method
      const response=await fetch(origin+'/api/'+method,{
        method:'POST',headers:{ cookie,'content-type':'application/json' },
        body:JSON.stringify({ type:'client-request',rpcId:crypto.randomUUID(),method,payload:{ args:raw?(request??{}):{ request } } }),
        signal:AbortSignal.timeout(15_000),
      })
      const value=await response.json()
      if(value.result?.ok!==true)evidence.rpcFailure={ method,code:value.result?.error?.code,...synthetic?{message:value.result?.error?.message}:{} }
      assert.equal(value.result?.ok,true,`RPC failed: ${method}`)
      return value.result.value
    }
    if(synthetic){
      const response=await fetch(origin+'/api/alaira/local-models',{
        headers:{cookie},signal:AbortSignal.timeout(15000),
      })
      assert.equal(response.status,200)
      const snapshot=await response.json()
      const expected=['alaira-llamacpp','alaira-ollama','alaira-qvac','alaira-lmstudio']
      const drivers=snapshot.drivers.filter(row=>expected.includes(row.metadata.id))
      assert.equal(drivers.length,4,'Local model drivers missing from shipped profile')
      assert(drivers.every(row=>row.metadata.kind==='model'&&!row.disposing),'Invalid local driver role')
      const qvac=snapshot.engines.find(row=>row.id==='qvac')
      const lmstudio=snapshot.engines.find(row=>row.id==='lmstudio')
      assert.equal(qvac.checked,false,'Cold inventory started QVAC')
      assert.equal(lmstudio.connected,false,'Cold inventory connected LM Studio')
      assert(snapshot.engines.every(row=>row.ownedProcess!==true&&!row.pending),'Cold inventory started a managed engine')
      evidence.localDrivers=drivers.map(({metadata,disposing})=>({id:metadata.id,kind:metadata.kind,disposing}))
      evidence.checks ??= []
      evidence.checks.push({name:'four-local-model-drivers-cold',passed:true,qvacChecked:false,lmStudioConnected:false})
      const describe=await rpc('settings/describe',undefined,true)
      const settings=describe.namespaces.find(row=>row.ns==='alaira-api-drivers')
      assert(settings?.autoGenerate,'API form missing')
      assert(!JSON.stringify(settings.schema).includes('validatePolicy'),'Host closure leaked to form')
      await rpc('settings/update',{ns:settings.ns,patch:{policies:{[provider]:{[model.id]:policy}}},expectedRevision:settings.revision},true)
      const invalid=await fetch(origin+'/api/settings/update',{
        method:'POST',headers:{cookie,'content-type':'application/json'},
        body:JSON.stringify({type:'client-request',rpcId:crypto.randomUUID(),method:'settings/update',payload:{args:{
          ns:settings.ns,patch:{policies:{[provider]:{[model.id]:{...policy,maxOutputTokens:-1}}}},
        }}}),signal:AbortSignal.timeout(15000),
      })
      assert.equal((await invalid.json()).result.ok,false,'Invalid tariff was saved')
      const current=(await rpc('settings/describe',undefined,true)).namespaces.find(row=>row.ns===settings.ns)
      assert.equal(current.value.policies[provider][model.id].maxOutputTokens,policy.maxOutputTokens)
      evidence.checks.push({name:'settings-form-valid-write-invalid-rollback',passed:true})
      if(contextPolicy){
        const context=(await rpc('settings/describe',undefined,true)).namespaces.find(row=>row.ns==='context-policy')
        assert(context?.autoGenerate,'Context configuration form missing')
        if(restoreContext){
          assert.equal(context.value.overlays[0].revision,2)
          assert.equal(context.value.overlays[0].limits.maxOutputTokens,32)
          evidence.checks.push({name:'context-settings-restored-after-process-restart',passed:true})
        }else{
        const overlay={...contextOverlay,revision:2,limits:{...contextLimits,maxOutputTokens:32}}
        await rpc('settings/update',{ns:context.ns,patch:{overlays:[overlay]},expectedRevision:context.revision},true)
        const before=(await rpc('settings/describe',undefined,true)).namespaces.find(row=>row.ns===context.ns)
        const rejected=await fetch(origin+'/api/settings/update',{
          method:'POST',headers:{cookie,'Content-Type':'application/json'},
          body:JSON.stringify({type:'client-request',rpcId:crypto.randomUUID(),method:'settings/update',payload:{args:{
            ns:context.ns,patch:{overlays:[{...overlay,compaction:{auto:true}}]},expectedRevision:before.revision,
          }}}),signal:AbortSignal.timeout(5000),
        })
        const result=await rejected.json()
        assert.equal(result.result?.ok,false,'Unknown context knob was accepted')
        const after=(await rpc('settings/describe',undefined,true)).namespaces.find(row=>row.ns===context.ns)
        assert.equal(after.revision,before.revision)
        assert.equal(after.value.overlays[0].revision,2)
        assert.equal(after.value.overlays[0].limits.maxOutputTokens,32)
        evidence.checks.push({name:'context-valid-write-unknown-knob-atomic-rejection',passed:true})
        }
      }
    }
    const start=performance.now()
    let page
    let sessionId
    evidence.checks ??= []
    const skipChat=catalogEvaluation||skipChatSmoke
    if(skipChat){
      page={ records:[] }
    }else{
    ;({ sessionId }=await rpc('session/create',{ cwd }))
    await rpc('session/selectModel',{ sessionId,provider,model:model.id })
    await rpc('session/prompt',{ sessionId,requestId:crypto.randomUUID(),mode:'queue',clientTimeZone:'America/Costa_Rica',
      content:[{ type:'text',text:'Call echo_probe once with value alaira-live-ok. After the tool result answer DONE, without any further tools.' }] })
    page=await wait(async()=>{
      const projection=await rpc('session/projections',{ sessionId })
      const page=await rpc('session/page',{ address:{ kind:'session',sessionId },throughSeq:projection.asOfSeq,maxMessages:30 })
      assert(page.records.some(row=>row.event?.type==='turn/end'),'Turn not complete')
      assert(page.records.some(row=>row.event?.type==='assistant/message'&&row.event.data.message.content
        .some(block=>block.type==='text'&&block.text.trim())),'Missing final assistant text')
      return page
    },90_000)
    }
    if(synthetic)evidence.standardToolNames=JSON.parse(await readFile(join(home,'tool-names.json'),'utf8')).filter(name=>name!=='echo_probe')
    if(contextPolicy){
      const outputs=JSON.parse(await readFile(join(home,'context-outputs.json'),'utf8'))
      const headers=page.records.filter(row=>row.event?.type==='request/header').map(row=>row.event.data.header.config.maxTokens)
      assert(outputs.length>0&&outputs.every(cap=>cap===32),'Provider did not receive the saved context output cap')
      assert(headers.length>0&&headers.every(cap=>cap===32),'Durable request header differs from the applied context cap')
      evidence.checks.push({name:'context-provider-cap-matches-durable-header',passed:true,outputCap:32,calls:outputs.length})
    }
    if(!skipChat){
      evidence.webStage='audit-readback'
      // Host-owned SQLite readback is independent of the HTTP response's success.
      const { DatabaseSync }=await import('node:sqlite')
      const auditSqlite=synthetic?join(home,'alaira','audit.sqlite'):profileAudit?.config?.path??join(home,'audit.sqlite')
      const db=new DatabaseSync(auditSqlite,{ readOnly:true })
      try{
        const facts=db.prepare('SELECT record FROM audit_records ORDER BY sequence').all().map(row=>JSON.parse(row.record).fact)
        assert(facts.some(fact=>fact.action==='session-admission'&&fact.result==='allow'),'No admitted session audit')
        if(synthetic){
          assert(facts.some(fact=>fact.action==='read'&&fact.phase==='outcome'&&fact.result==='success'))
          assert(facts.some(fact=>fact.action==='echo_probe'&&fact.phase==='outcome'&&fact.result==='deny'))
          assert(!facts.some(fact=>fact.action==='echo_probe'&&fact.result==='success'))
        }else assert.equal(facts.filter(fact=>fact.action==='echo_probe'&&fact.phase==='outcome'&&fact.result==='success').length,1)
        evidence.webAudit=facts.map(({ action,phase,result,origin })=>({ action,phase,result,origin }))
      }
      finally{db.close()}
      evidence.checks.push({ name:'shipped-web-gateway-session-tool',passed:true,anonymousStatus:anon.status,
        durationMs:Math.round(performance.now()-start),pageRecordCount:page.records.length,browserInteraction:false })
    }else{
      evidence.checks.push({ name:'catalog-live-boot',passed:true,anonymousStatus:anon.status,durationMs:Math.round(performance.now()-start),browserInteraction:false })
    }
    await afterChecks?.({ origin,cookie,rpc,sessionId })
    evidence.webStage='completed'
  }catch(error){
    evidence.webFailure={ kind:error.name,code:error.code,assertion:error.code==='ERR_ASSERTION'?String(error.message).split('\n')[0]:undefined }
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
    if(!evidence.webFailure)assert.equal(child.exitCode,0,'Web profile shutdown failed')
    await Promise.all(logs.map(log=>new Promise(resolve=>log.end(resolve))))
    evidence.webHostExited=true
  }
}
