import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const [core,built]=process.argv.slice(2).map(path=>resolve(path))
if(!core||!built)throw new Error('Provide Alaira and the compiled DSH checkout')
const local=f=>import(pathToFileURL(join(core,'alaira-core/src',f)).href)
const [{DshSdkTaskEvaluator},{parseTaskManifest},{profilePatchText}]=await Promise.all([
  local('hosts/dsh-sdk/evaluator.ts'),local('tasks/manifest.ts'),local('hosts/dsh-sdk/profile-patch.ts'),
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
  const task=parseTaskManifest({suite:'alaira-task-suite',suiteVersion:'1.0.0',id:'isolated-audit',version:'1.0.0',
    title:'Local isolated audit smoke',modality:'text',input:{instructions:'Answer with fixture response.',fixtures:{}},
    verifier:{kind:'exact-text',expected:'audited fixture response'},metric:{name:'fixture',unit:'ratio'},requires:['text']},'isolated-keyless')
  const driver={metadata:{apiVersion:1,id:'fixture',kind:'model',tools:'declarative',implementation:{name:'fixture',version:'1'}}}
  const authority={signal:new AbortController().signal,alive:()=>true}
  const run=async model=>{
    const {verification,policyAudit,cost,usage}=await evaluator.evaluate(task,driver,{
      provider:'alaira-sdk-audit-fixture',model,maxTokens:128,
    },authority,{patches:[candidate]})
    assert.equal(verification.status,'pass')
    assert.deepEqual(policyAudit,{state:'complete',violations:model==='clean'?0:1})
    assert.equal(cost.complete,true)
    return {model,classification:verification.status,policyAudit,cost,usage}
  }
  const series=[await run('clean'),await run('denied')]
  assert.deepEqual(await Promise.all([run('clean'),run('denied')]),series)
  console.log(JSON.stringify({node:process.versions.node,fingerprint:evaluator.fingerprint(),observations:4,
    scopedAudits:series,realModelRuns:0},null,2))
}finally{await rm(root,{recursive:true,force:true})}
