import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const [core,built]=process.argv.slice(2).map(path=>resolve(path))
if(!core||!built)throw new Error('Provide Alaira and the compiled DSH checkout')
const local=f=>import(pathToFileURL(join(core,'alaira-core/src',f)).href)
const [{DshSdkTaskEvaluator},{runCampaignFromConfig},{parseLauncherConfig},{ModelHarnessProfileStore},{ExperimentLedger}]=await Promise.all([
  local('hosts/dsh-sdk/evaluator.ts'),local('launcher/compose.ts'),local('launcher/config.ts'),
  local('userland/profile-store.ts'),local('ledger/ledger.ts'),
])
const root=await mkdtemp(join(tmpdir(),'alaira-isolated-sdk-smoke-'))
try{
  const fixture=join(root,'synthetic-model.mjs')
  const modelTemplate=await readFile(join(core,'alaira-core/test/fixtures/dsh-audit/runtime-model.mjs'),'utf8')
  const needle="const text = 'audited fixture response'"
  assert.ok(modelTemplate.includes(needle))
  await writeFile(fixture, modelTemplate.replace(needle,
    "const text = model === 'profile-sensitive' && !JSON.stringify([options.system ?? '', options.messages ?? []]).includes('alaira-fixture-approved') ? 'baseline fixture response' : 'audited fixture response'"))
  const fixturePatch=join(root,'fixture.yml')
  await writeFile(fixturePatch,`- insert:\n    - id: alaira-conformance-mock\n      name: ${JSON.stringify(fixture)}\n`)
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
  const catalog=join(root,'catalog')
  await mkdir(catalog)
  for(let i=0;i<8;i++){
    const task={suite:'alaira-task-suite',suiteVersion:'1.0.0',id:'synthetic-'+i,version:'1.0.0',title:'Synthetic profile-sensitive task',
      modality:'text',input:{instructions:'Respond with the configured fixture output.',fixtures:{}},
      verifier:{kind:'exact-text',expected:'audited fixture response'},requires:['text'],metric:{name:'fixture',unit:'ratio'}}
    await writeFile(join(catalog,`t${i}.task.json`),JSON.stringify(task))
  }
  const relativePath='userland/prompts/format.txt'
  const bodies=['alaira-fixture-approved: first candidate.\n','alaira-fixture-approved: later candidate.\n']
  const patchesPath=join(root,'scripted-patches.json')
  await writeFile(patchesPath,JSON.stringify({rounds:[bodies.map(content=>({relativePath,content,
    audit:{targetSignature:'fixture-profile',surface:'prompt',expectedEffect:'Synthetic response',regressionRisks:[]}}))]}))
  const fixtureRoot=join(core,'alaira-core/test/fixtures/launcher')
  const config=parseLauncherConfig(JSON.stringify({
    version:1,campaignId:'audited-promotion-fixture',enabled:true,
    roots:{evaluator:join(root,'evaluator'),proposer:join(root,'proposer')},
    host:{kind:'dsh-sdk',command:join(built,'apps/cli/lib/bin.js')},
    model:{provider:'alaira-sdk-audit-fixture',model:'profile-sensitive'},
    gpu:{vendor:'nvidia',allowFallback:false,lockPath:join(root,'fixture.lock')},
    loop:{maxRounds:1,candidateCount:2,tauPar:1},gate:{rho:0.1},
    run:{goal:'Run a synthetic audited promotion',catalogDirectory:catalog,partitionSeed:'audited-positive',
      repetitions:1,maxTokens:128,harnessProfile:join(fixtureRoot,'harness-profile.json'),
      baseProfileDirectory:join(fixtureRoot,'base'),identity:{driverId:'fixture',modelId:'profile-sensitive'},markActor:'fixture-auditor',
      proposer:{kind:'scripted',patchesFile:patchesPath}},
  }))
  const run=await runCampaignFromConfig(config,{auditedDshEvaluator:evaluator,auditedTaskConcurrency:3})
  if(run.profileAfter===run.profileBefore){
    const events=(await readFile(run.eventsPath,'utf8')).split('\n').filter(Boolean).map(line=>JSON.parse(line))
    console.error(JSON.stringify({summaries:run.result.summaries,decisions:events.filter(row=>row.type==='gate.decided'||row.type==='merge.finished').map(row=>row.attributes)}))
  }
  assert.notEqual(run.profileAfter,run.profileBefore)
  assert.equal(run.result.summaries[0].decision,'merged')
  const store=await ModelHarnessProfileStore.open(join(root,'evaluator/profiles'),join(root,'proposer/audited-promotion-fixture/repo'))
  const active=await store.resolveByDigest(run.profileAfter)
  const artifact=active.artifacts.find(item=>item.path===relativePath)
  assert.equal(artifact?.digest,createHash('sha256').update(bodies[1]).digest('hex'))
  const ledger=await ExperimentLedger.open(join(root,'evaluator/ledger.sqlite'),100_000)
  try{
    const mark=ledger.read().at(-1)
    assert.equal(mark?.payload.kind,'verification-mark')
    assert.equal(mark?.payload.mark.artifactDigest,run.profileAfter)
    console.log(JSON.stringify({node:process.versions.node,kind:'positive compiled-SDK promotion in disposable fixture campaign',
      rounds:run.result.roundsCompleted,decision:run.result.summaries[0].decision,activeProfile:run.profileAfter,
      exactLastPatchDigest:artifact.digest,ledgerMarkSequence:mark.sequence,realModelRuns:0},null,2))
  }finally{ledger.close()}
}finally{await rm(root,{recursive:true,force:true})}
