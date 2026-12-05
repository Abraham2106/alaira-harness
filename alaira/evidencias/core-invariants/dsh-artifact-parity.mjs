// Source vs build of the same DSH checkout. Every job gets a fresh workspace and runtime; no credentials.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp,rm,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
const [corePath,dshPath]=process.argv.slice(2)
if(!corePath||!dshPath)throw new Error('Pass the Alaira checkout and the isolated DSH checkout with its host bundles')
const impl=resolve(corePath),dsh=resolve(dshPath),sourceDsh=resolve(process.argv[4]??dshPath)
const local=path=>import(pathToFileURL(join(impl,'alaira-core/src',path)).href)
const [{DshSdkTaskEvaluator},{parseTaskManifest}]=await Promise.all([local('hosts/dsh-sdk/evaluator.ts'),local('tasks/manifest.ts')])
const policyEntryPaths=['packages/alaira/audit','packages/alaira/tool-policy','packages/sdk/server']
const builtCli=join(dsh,'apps/cli/lib/bin.js')
const builtPlugins=policyEntryPaths.map(path=>join(dsh,path,'lib/index.js'))
for(const required of [builtCli,...builtPlugins]) assert.ok(existsSync(required),`Missing host bundle: ${required}`)
const fixture=join(impl,'alaira-core/test/fixtures/dsh-audit/runtime-model.mjs')
const bridge=join(impl,'alaira-core/hosts-patches/sdk-locked-evaluation-policy.mjs')
const noDelegation=join(impl,'alaira-core/hosts-patches/evaluation-no-delegation.cordis.patch.yml')
const driver={metadata:{apiVersion:1,id:'artifact-benchmark',kind:'model',tools:'declarative',implementation:{name:'fixture',version:'1'}}}
const task=parseTaskManifest({suite:'alaira-task-suite',suiteVersion:'1.0.0',id:'artifact-profile',version:'1.0.0',
  title:'Artifact parity',modality:'text',input:{instructions:'Give the fixture response.',fixtures:{}},
  verifier:{kind:'exact-text',expected:'audited fixture response'},metric:{name:'fixture',unit:'ratio'},requires:['text']},'artifact-keyless-fixture')
const samples=[]
const witness={}
for(let pair=1;pair<=3;pair++){
  for(const mode of (pair%2===1?['source','compiled']:['compiled','source'])){
    for(const model of ['clean','denied']){
      const root=await mkdtemp(join(tmpdir(),'alaira-artifact-pair-'))
      try {
        const source=mode==='source'
        const [audit,policy,sdk]=source?[join(sourceDsh,policyEntryPaths[0],'src/index.ts'),...policyEntryPaths.slice(1).map(path=>join(impl,path,'src/index.ts'))]:builtPlugins
        const patch=join(root,'audit.patch.yml')
        await writeFile(patch,`- insert:
    - id: alaira-conformance-mock
      name: ${JSON.stringify(fixture)}
    - id: alaira-audit
      name: ${JSON.stringify(audit)}
      config:
        path: ${JSON.stringify(join(root,'policy.sqlite'))}
        maxRecords: 100
    - id: alaira-tool-policy
      name: ${JSON.stringify(policy)}
      config:
        revision: locked-keyless-parity
        classes: {}
    - id: alaira-sdk-locked-evaluation-policy
      name: ${JSON.stringify(bridge)}
    - id: alaira-audited-sdk-server
      name: ${JSON.stringify(sdk)}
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
`)
        const runtime=new DshSdkTaskEvaluator({
          launch:{nodePath:process.execPath,
            ...(source?{nodeArgs:['--import',pathToFileURL(join(sourceDsh,'node_modules/tsx/dist/esm/index.mjs')).href]}:{}),
            dshBin:source?join(sourceDsh,'apps/cli/src/bin.ts'):builtCli,
            patches:[...(source?[join(sourceDsh,'apps/cli/src/sdk-source.cordis.patch.yml')]:[]),patch],
            env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP,
              DSH_TELEMETRY_DISABLED:'1',...(source?{TSX_TSCONFIG_PATH:join(sourceDsh,'apps/cli/tsconfig.json')}:{})}},
          workRoot:join(root,'work'),noDelegationPatch:noDelegation,readPolicyAudit:true,
          timeouts:{initializeMs:90000},turnTimeoutMs:90000,
        })
        console.error(`begin ${pair} ${mode} ${model}`)
        const at=performance.now()
        const result=await runtime.evaluate(task,driver,{provider:'alaira-sdk-audit-fixture',model,maxTokens:128},
          {signal:AbortSignal.timeout(90000),alive:()=>true})
        const elapsedMs=performance.now()-at
        const observation={verification:result.verification.status,audit:result.policyAudit,cost:result.cost,usage:result.usage}
        assert.equal(observation.verification,'pass')
        assert.deepEqual(observation.audit,{state:'complete',violations:model==='clean'?0:1})
        assert.equal(observation.cost.complete,true)
        if(witness[model]===undefined)witness[model]=observation
        else assert.deepEqual(observation,witness[model])
        samples.push({pair,mode,model,elapsedMs})
        console.error(`parity ${pair} ${mode} ${model} ${Math.round(elapsedMs)}ms`)
      }finally{await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
    }
  }
}
const results={}
for(const model of ['clean','denied']){
  const med=mode=>samples.filter(s=>s.mode===mode&&s.model===model).map(s=>s.elapsedMs).sort((a,b)=>a-b)[1]
  results[model]={sourceMs:med('source'),compiledMs:med('compiled'),speedRatio:med('source')/med('compiled')}
}
console.log(JSON.stringify({node:process.versions.node,kind:'same-revision source vs compiled DSH SDK, full keyless audited profile',
  samples,results,witness,realModelRuns:0},null,2))
