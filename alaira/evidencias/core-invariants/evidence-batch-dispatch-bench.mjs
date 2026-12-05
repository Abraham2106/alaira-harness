import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {performance} from 'node:perf_hooks'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const [core,built]=process.argv.slice(2,4).map(path=>resolve(path))
const pairs=Number(process.argv[4]??3)
assert.ok(Number.isSafeInteger(pairs)&&pairs>0&&pairs<=6)
if(!core||!built)throw new Error('Provide Alaira and the compiled DSH checkout')
const local=f=>import(pathToFileURL(join(core,'alaira-core/src',f)).href)
const [{DshSdkTaskEvaluator},{parseTaskManifest},{profilePatchText},{TaskCatalog},{splitTaskCatalog},
  {CampaignEvaluator},{CampaignEvidenceStore}]=await Promise.all([
  local('hosts/dsh-sdk/evaluator.ts'),local('tasks/manifest.ts'),local('hosts/dsh-sdk/profile-patch.ts'),
  local('tasks/catalog.ts'),local('tasks/partitions.ts'),local('tasks/campaign-evaluator.ts'),local('tasks/campaign-evidence.ts'),
])
const root=await mkdtemp(join(tmpdir(),'alaira-isolated-sdk-smoke-'))
try{
  const fixture=join(core,'alaira-core/test/fixtures/dsh-audit/runtime-model.mjs')
  const fixturePatch=join(root,'fixture.yml'), candidate=join(root,'profile.yml')
  await writeFile(fixturePatch,`- insert:\n    - id: alaira-conformance-mock\n      name: ${JSON.stringify(fixture)}\n`)
  await writeFile(candidate,profilePatchText('Answer using the fixture response.'))
  const evaluator=new DshSdkTaskEvaluator({
    launch:{nodePath:process.execPath,dshBin:join(built,'apps/cli/lib/bin.js'),patches:[fixturePatch],
      env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP}},
    workRoot:root,
    isolatedAudit:{auditModule:join(built,'packages/alaira/audit/lib/index.js'),
      policyModule:join(built,'packages/alaira/tool-policy/lib/index.js'),
      lockedBridge:join(core,'alaira-core/hosts-patches/sdk-locked-evaluation-policy.mjs'),
      sdkServer:join(built,'packages/sdk/server/lib/index.js'),maxRecords:100,revision:'isolated-keyless'},
    timeouts:{initializeMs:90000},turnTimeoutMs:90000,
  })
  assert.equal(evaluator.concurrentSessionIsolation,true)
  const catalog=TaskCatalog.from(Array.from({length:8},(_,i)=>parseTaskManifest({
    suite:'alaira-task-suite',suiteVersion:'1.0.0',id:'isolated-'+(i+1),version:'1.0.0',
    title:'Keyless audited task',modality:'text',input:{instructions:'Return fixture text.',fixtures:{}},
    verifier:{kind:'exact-text',expected:i%3===0?'the other answer':'audited fixture response'},
    requires:['text'],metric:{name:'fixture',unit:'ratio'},
  },'isolated-keyless')))
  const split=splitTaskCatalog(catalog,{seed:'isolated-preset-parity'})
  const driver={metadata:{apiVersion:1,id:'fixture',kind:'model',tools:'declarative',implementation:{name:'fixture',version:'1'}}}
  const authority={signal:new AbortController().signal,alive:()=>true}
  const audit={read:async()=>{throw new Error('Legacy audit path must not run')}}
  const store=new CampaignEvidenceStore(join(root,'evidence.sqlite'))
  const samples=[],witness={}
  try{
    for(let pair=1;pair<=pairs;pair++){
      for(const model of(pair%2?['clean','denied']:['denied','clean'])){
        for(const mode of(pair%2?['single','grouped']:['grouped','single'])){
          const evaluationId=`fixture-${pair}-${model}-${mode}`
          const reserve=store.reserve.bind(store), settle=store.settle.bind(store), read=store.read.bind(store)
          const groupedWidths=[]
          const port={reserve,settle,read,...(mode==='grouped'?{reserveBatch(keys){
            store.reserveBatch(keys)
            groupedWidths.push(keys.length)
          }}:{})}
          const campaign=new CampaignEvaluator(catalog,evaluator,audit,{
            split,repetitions:1,maxConcurrentTasks:3,requireTaskPolicyAudit:true,
            ...(mode==='grouped'?{groupEvidenceReservations:true}:{}),
            evidence:{store:port,evaluationId,profileDigest:'a'.repeat(64)},
          })
          const start=performance.now()
          const {evaluationId:_id,...result}=await campaign.evaluateHeldPartitions(driver,{
            provider:'alaira-sdk-audit-fixture',model,maxTokens:128,
          },authority,{patches:[candidate]})
          const elapsedMs=performance.now()-start
          const records=store.read(evaluationId).map(({key:{evaluationId:_id,...key},...row})=>({key,...row}))
          assert.equal(result.policyAuditComplete,true)
          assert.equal(result.cost.complete,true)
          assert.equal(result.executions.completed,6)
          assert.equal(records.length,6)
          assert.ok(records.every(row=>row.state==='completed'&&row.policyAudit?.state==='complete'&&row.policyAudit.violations===(model==='clean'?0:1)))
          assert.equal(result.totalViolations,model==='clean'?0:6)
          const observation={result,records}
          if(witness[model]===undefined)witness[model]=observation
          else assert.deepEqual(observation,witness[model])
          if(mode==='grouped')assert.ok(groupedWidths.some(width=>width>1))
          samples.push({pair,model,mode,elapsedMs,groupedWidths})
          console.error(`${evaluationId} ${Math.round(elapsedMs)} ms`)
        }
      }
    }
  }finally{store.close()}
  const median=(model,mode)=>{
    const xs=samples.filter(s=>s.model===model&&s.mode===mode).map(s=>s.elapsedMs).sort((a,b)=>a-b)
    return xs.length%2?xs[Math.floor(xs.length/2)]:(xs[xs.length/2-1]+xs[xs.length/2])/2
  }
  const results=Object.fromEntries(['clean','denied'].map(model=>{
    const {result,records}=witness[model]
    return [model,{singleMs:median(model,'single'),groupedMs:median(model,'grouped'),ratio:median(model,'single')/median(model,'grouped'),
      evidenceSha256:createHash('sha256').update(JSON.stringify(records)).digest('hex'),
      fingerprint:result.comparison.evaluatorDigest,cost:result.cost,violations:result.totalViolations}]
  }))
  console.log(JSON.stringify({node:process.versions.node,kind:'audited compiled SDK, width three; per-row vs grouped SQLite reservation',observations:samples.length*6,
    samples,results,realModelRuns:0},null,2))
}finally{await rm(root,{recursive:true,force:true})}
