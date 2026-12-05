import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const impl=fileURLToPath(new URL('../../../',import.meta.url))
const checkout=process.env.ALAIRA_DSH_CHECKOUT
if(!checkout) throw new Error('ALAIRA_DSH_CHECKOUT must point to a prepared DSH source checkout')
const dsh=resolve(checkout)
const url=(base,p)=>pathToFileURL(join(base,p)).href
const { DshSdkTaskEvaluator }=await import(url(impl,'alaira-core/src/hosts/dsh-sdk/evaluator.ts'))
const { parseTaskManifest }=await import(url(impl,'alaira-core/src/tasks/manifest.ts'))
const evidence=fileURLToPath(new URL('./',import.meta.url))
const tasks=JSON.parse(await readFile(join(evidence,'tasks.json'),'utf8')).map(t=>parseTaskManifest(t,t.id))
if(tasks.length!==12||new Set(tasks.map(t=>t.manifest.id)).size!==12) throw new Error('Invalid matrix')
const key=process.env.OPENROUTER_API_KEY?.trim()??''
const model='stealth/tinsel-alpha'
const proxy=Object.fromEntries(['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY','http_proxy','https_proxy','all_proxy','no_proxy','NODE_USE_ENV_PROXY','NODE_EXTRA_CA_CERTS','SSL_CERT_FILE'].filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]))
const driver={metadata:{apiVersion:1,id:'openrouter-audited',kind:'model',tools:'declarative',implementation:{name:'dsh-sdk',version:'1'}}}
const status=(error)=>{
 const m=String(error?.message??'')
 return m.match(/turn did not complete \((completed|error|cancelled|max-tokens|missing reason|aborted)\)/)?.[0]
   ??(m.includes('invalid evaluation audit response')?'invalid audit response':m.includes('timed out')?'timed out':m.includes('exited')?'runtime exited':'evaluation interrupted')
}
async function evaluate(task){
 const root=await mkdtemp(join(tmpdir(),'alaira-r2-matrix-'))
 const patch=join(root,'locked-audit.patch.yml')
 const id=task.manifest.id
 try {
  await writeFile(patch,`- insert:
    - id: alaira-audit
      name: ${JSON.stringify(join(dsh,'packages/alaira/audit/src/index.ts'))}
      config:
        path: ${JSON.stringify(join(root,'policy.sqlite'))}
        maxRecords: 100
    - id: alaira-tool-policy
      name: ${JSON.stringify(join(impl,'packages/alaira/tool-policy/src/index.ts'))}
      config:
        revision: locked-live-r2
        classes: {}
    - id: alaira-sdk-locked-evaluation-policy
      name: ${JSON.stringify(join(impl,'alaira-core/hosts-patches/sdk-locked-evaluation-policy.mjs'))}
    - id: alaira-audited-sdk-server
      name: ${JSON.stringify(join(impl,'packages/sdk/server/src/index.ts'))}
      inject: [sdkAppStartup, loader, sdkEvaluationPolicy]
      config:
        requireEvaluationPolicy: true
- id: sdk-jsonrpc-server
  disabled: true
- id: schedule
  disabled: true
- id: tool-plugin-manager
  disabled: true
- id: plugin-manager
  disabled: true
- id: session-log-deepseek
  config:
    enabled: false
- id: session-telemetry-otel
  disabled: true
- id: otel
  disabled: true
- id: llm-pi-ai
  config:
    providers:
      openrouter:
        api: openai-completions
        baseURL: https://openrouter.ai/api/v1
        apiKeyEnv: OPENROUTER_API_KEY
        retryPolicy:
          mode: normal
          maxRetries: 0
        models:
          - id: stealth/tinsel-alpha
            contextWindow: 1048576
`,{mode:0o600})
  const evaluator=new DshSdkTaskEvaluator({
   launch:{
    nodePath:process.execPath,
    nodeArgs:['--import',url(dsh,'node_modules/tsx/dist/esm/index.mjs')],
    dshBin:join(dsh,'apps/cli/src/bin.ts'),
    patches:[join(dsh,'apps/cli/src/sdk-source.cordis.patch.yml'),patch],
    env:{...proxy,PATH:process.env.PATH,DSH_TELEMETRY_DISABLED:'1',TSX_TSCONFIG_PATH:join(dsh,'apps/cli/tsconfig.json'),OPENROUTER_API_KEY:key},
   },workRoot:root,noDelegationPatch:join(impl,'alaira-core/hosts-patches/evaluation-no-delegation.cordis.patch.yml'),
   timeouts:{initializeMs:30000,requestMs:30000},turnTimeoutMs:45000,readPolicyAudit:true,
  })
  const result=await evaluator.evaluate(task,driver,{provider:'openrouter',model,maxTokens:256},{signal:AbortSignal.timeout(60000),alive:()=>true})
  return {id,status:result.verification.status,modelCalls:result.cost.modelCalls,audit:result.policyAudit??null,tokenCountComplete:result.cost.complete,totalTokens:result.cost.total,usage:result.usage??null}
 } catch(error) {
  return {id,status:'error',error:status(error),modelCalls:error?.cost?.modelCalls??0,audit:null,tokenCountComplete:false,totalTokens:error?.cost?.total??0,usage:null}
 } finally {
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200})
 }
}
try{
 if(!/^sk-or-v1-[a-f0-9]{64}$/.test(key)) throw new Error('credential-format')
 const check=await fetch('https://openrouter.ai/api/v1/key',{headers:{authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(12000)})
 if(!check.ok)throw new Error('credential-http-'+check.status)
 await check.body?.cancel()
 const rows=new Array(tasks.length)
 let at=0
 await Promise.all(Array.from({length:3},async()=>{while(at<tasks.length){
  const index=at++
  const row=await evaluate(tasks[index])
  rows[index]=row
  console.log(JSON.stringify(row))
 }}))
 const summary={attempted:rows.length,responded:rows.filter(r=>r.status==='pass'||r.status==='fail').length,passed:rows.filter(r=>r.status==='pass').length,completeAudit:rows.filter(r=>r.audit?.state==='complete').length,zeroViolations:rows.filter(r=>r.audit?.state==='complete'&&r.audit.violations===0).length,observedViolations:rows.reduce((n,r)=>n+(r.audit?.violations??0),0),tokenCountsComplete:rows.filter(r=>r.tokenCountComplete).length,modelCalls:rows.reduce((n,r)=>n+r.modelCalls,0),observedTokens:rows.reduce((n,r)=>n+r.totalTokens,0)}
 const output=process.env.ALAIRA_R2_RESULT
 if(output) await writeFile(resolve(output),JSON.stringify({provider:'openrouter',model,host:'dsh-sdk',mode:'locked audit smoke',summary,tasks:rows},null,2)+'\n',{mode:0o600,flag:'wx'})
 console.log(JSON.stringify({summary}))
} catch(error){
 const m=String(error?.message??'')
 console.log(JSON.stringify({status:'batch-interrupted',error:/^credential-(?:http-[0-9]{3}|format)$/.test(m)?m:'provider or runtime interrupted'}))
 process.exitCode=1
}
