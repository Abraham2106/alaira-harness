// Instrument only this fixture process. Keep actual SDK subprocesses, DBs and model fixture isolated.
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [core,built] = process.argv.slice(2,4).map(path=>resolve(path))
const repetitions = Number(process.argv[4] ?? 2)
const tasksPerSample = Number(process.argv[5] ?? 6)
const local = f=>import(pathToFileURL(join(core,'alaira-core/src',f)).href)
const [{DshSdkTaskEvaluator},{DshSdkRuntime},{parseTaskManifest},{profilePatchText}] = await Promise.all([
  local('hosts/dsh-sdk/evaluator.ts'),local('hosts/dsh-sdk/runtime.ts'),local('tasks/manifest.ts'),local('hosts/dsh-sdk/profile-patch.ts'),
])
const timer = new AsyncLocalStorage()
function instrument(target,key,label){
  const original=target[key]
  target[key]=async function(...args){
    const observation=timer.getStore()
    const start=performance.now()
    try { return await original.apply(this,args) } finally {
      if(observation) {
        assert.equal(observation.phases[label],undefined)
        observation.phases[label]={start:start-observation.start,duration:performance.now()-start}
      }
    }
  }
}
instrument(DshSdkRuntime,'start','start')
instrument(DshSdkRuntime.prototype,'prompt','turn')
instrument(DshSdkRuntime.prototype,'readEvaluationAudit','audit')
instrument(DshSdkRuntime.prototype,'close','close')
const root=await mkdtemp(join(tmpdir(),'alaira-sdk-phase-profile-'))
const quantile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]
try {
  const fixture = join(core,'alaira-core/test/fixtures/dsh-audit/runtime-model.mjs')
  const fixturePatch=join(root,'fixture.yml')
  await writeFile(fixturePatch,`- insert:\n    - id: alaira-conformance-mock\n      name: ${JSON.stringify(fixture)}\n`)
  const evaluator=new DshSdkTaskEvaluator({
    launch:{nodePath:process.execPath,dshBin:join(built,'apps/cli/lib/bin.js'),patches:[fixturePatch],env:{PATH:process.env.PATH}},
    workRoot:root,
    isolatedAudit:{auditModule:join(built,'packages/alaira/audit/lib/index.js'),policyModule:join(built,'packages/alaira/tool-policy/lib/index.js'),
      lockedBridge:join(core,'alaira-core/hosts-patches/sdk-locked-evaluation-policy.mjs'),
      sdkServer:join(built,'packages/sdk/server/lib/index.js'),maxRecords:100,revision:'phase-width-keyless'},
    timeouts:{initializeMs:90_000},turnTimeoutMs:90_000,
  })
  const task=parseTaskManifest({suite:'alaira-task-suite',suiteVersion:'1.0.0',id:'phase-fixture',version:'1.0.0',
    title:'Local phase profile',modality:'text',input:{instructions:'Answer with fixture response.',fixtures:{}},
    verifier:{kind:'exact-text',expected:'audited fixture response'},metric:{name:'fixture',unit:'ratio'},requires:['text']},'keyless')
  const driver={metadata:{apiVersion:1,id:'fixture',kind:'model',tools:'declarative',implementation:{name:'fixture',version:'1'}}}
  const options=Object.freeze({canonicalProfilePatch:profilePatchText('Answer using the fixture response.')})
  async function measureOne(model) {
    const record={start:performance.now(),phases:{}}
    return timer.run(record,async()=>{
      const {verification,policyAudit,cost,usage}=await evaluator.evaluate(task,driver,
        {provider:'alaira-sdk-audit-fixture',model,maxTokens:128},{signal:new AbortController().signal,alive:()=>true},options)
      const elapsed=performance.now()-record.start
      const {start,turn,audit,close}=record.phases
      assert.equal(verification.status,'pass')
      assert.deepEqual(policyAudit,{state:'complete',violations:model==='clean'?0:1})
      assert.equal(cost.complete,true)
      return {
        evidence:{verification:verification.status,policyAudit,cost,usage},
        phases:{prepare:start.start,initialize:start.duration,turn:turn.duration,audit:audit.duration,close:close.duration,
          verifyAndCleanup:elapsed-close.start-close.duration,total:elapsed},
      }
    })
  }
  const expectation={}
  for(const mode of ['clean','denied']) expectation[mode]=Object.freeze((await measureOne(mode)).evidence)
  const variants=[['clean',1],['clean',2],['clean',3],['clean',4],['denied',1],['denied',2],['denied',3],['denied',4]]
  const samples=[]
  for(let replicate=0;replicate<repetitions;replicate++) {
    const order=replicate%2?[...variants].reverse():variants
    for(const [model,width] of order) {
      let next=0
      const rows=[]
      const start=performance.now()
      await Promise.all(Array.from({length:width},async()=>{
        while(next<tasksPerSample){const index=next++;rows[index]=await measureOne(model)}
      }))
      const elapsed=performance.now()-start
      for(const row of rows)assert.deepEqual(row.evidence,expectation[model])
      samples.push({replicate:replicate+1,model,width,elapsed,phases:rows.map(row=>row.phases)})
    }
  }
  const summary=variants.map(([model,width])=>{
    const queue=samples.filter(row=>row.model===model&&row.width===width)
    const phases=queue.flatMap(row=>row.phases)
    return {model,width,queueMedianMs:quantile(queue.map(row=>row.elapsed),.5),
      queueRangeMs:[Math.min(...queue.map(row=>row.elapsed)),Math.max(...queue.map(row=>row.elapsed))],
      taskPhases:Object.fromEntries(Object.keys(phases[0]).map(label=>[label,{
        medianMs:quantile(phases.map(row=>row[label]),.5),p95Ms:quantile(phases.map(row=>row[label]),.95),
      }]))}
  })
  console.log(JSON.stringify({node:process.versions.node,measured:'isolated compiled SDK process per task, numeric phase timings only',
    repetitions,tasksPerSample,observations:samples.length*tasksPerSample,realModelRuns:0,
    evidenceSha256:createHash('sha256').update(JSON.stringify(expectation)).digest('hex'),expected:expectation,summary,samples},null,2))
} finally { await rm(root,{recursive:true,force:true}) }
