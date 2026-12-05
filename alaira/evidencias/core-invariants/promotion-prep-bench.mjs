import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'

const [beforePath, afterPath] = process.argv.slice(2)
if (!beforePath || !afterPath) throw new Error('Pass before and after Alaira checkouts')
const count=Number(process.argv[4]??128)
assert.ok(Number.isSafeInteger(count)&&count>0&&count<=512)
const variants={before:resolve(beforePath),after:resolve(afterPath)}
const samples=[]
let witness
for(let pass=0;pass<3;pass++){
  for(const name of (pass%2===0?['before','after']:['after','before'])){
    const checkout=variants[name]
    const local=(path)=>import(pathToFileURL(join(checkout,'alaira-core',path)).href)
    const [{runCampaignFromConfig},{parseLauncherConfig},{profileContains,ScriptedTaskEvaluator},{ModelHarnessProfileStore}]
      = await Promise.all([local('src/launcher/compose.ts'),local('src/launcher/config.ts'),local('test/contracts/doubles.ts'),local('src/userland/profile-store.ts')])
    const fixtures=join(checkout,'alaira-core/test/fixtures/launcher')
    const root=await mkdtemp(join(tmpdir(),'alaira-promotion-prep-'))
    try{
      const base=join(root,'base')
      const prompts=join(base,'userland/prompts')
      await mkdir(prompts,{recursive:true})
      await writeFile(join(prompts,'format.txt'),'use the original classifier\n')
      for(let index=0;index<count;index++) await writeFile(join(prompts,'constant-'+String(index).padStart(3,'0')+'.txt'),`${index}:${'x'.repeat(4096)}\n`)
      const identity={driverId:'scripted-driver',modelId:'scripted-model'}
      const config=parseLauncherConfig(JSON.stringify({
        version:1,enabled:true,campaignId:'archive-prep-fixture',
        roots:{evaluator:join(root,'evaluator'),proposer:join(root,'proposer')},
        host:{kind:'dsh-sdk',command:join(fixtures,'scripted-runtime.mjs')},
        model:{provider:'local',model:'fixture'},
        gpu:{vendor:'nvidia',allowFallback:false,lockPath:join(root,'gpu.lock')},
        loop:{maxRounds:1,candidateCount:1,tauPar:1},gate:{rho:0.1},
        run:{goal:'fixture status',catalogDirectory:join(fixtures,'catalog'),partitionSeed:'launcher-seed',repetitions:1,
          harnessProfile:join(fixtures,'harness-profile.json'),baseProfileDirectory:base,
          identity,markActor:'local-fixture',proposer:{kind:'scripted',patchesFile:join(fixtures,'patches.json')}},
      }))
      const evaluator=new ScriptedTaskEvaluator({label:'archive-preparation-fixture',
        respond:(_definition,patches)=>({text:profileContains(patches,'answer-ok')?'{"status":"ok"}':'{"status":"pending"}'})})
      const times=new Map()
      const at=performance.now()
      const outcome=await runCampaignFromConfig(config,{evaluator,sinks:[{publish(event){
        if(event.type==='gate.decided'&&event.attributes.decision!=='accept')return
        if (['gate.decided','promotion.prepared','promotion.committed'].includes(event.type))times.set(event.type,performance.now())
      },flush(){}}]})
      const wallMs=performance.now()-at
      assert.equal(outcome.result.summaries[0]?.decision,'promoted')
      assert.notEqual(outcome.profileAfter,outcome.profileBefore)
      assert.ok(times.has('gate.decided')&&times.has('promotion.prepared')&&times.has('promotion.committed'))
      const store=await ModelHarnessProfileStore.open(join(root,'evaluator/profiles'),join(root,'proposer/archive-prep-fixture/repo'))
      const active=await store.resolveByDigest(outcome.profileAfter)
      const parity={before:outcome.profileBefore,after:outcome.profileAfter,artifactCount:active.artifacts.length,
        decision:outcome.result.summaries[0].decision,stopped:outcome.result.stopReason}
      if(witness===undefined)witness=parity
      else assert.deepEqual(parity,witness)
      samples.push({name,pass:pass+1,wallMs,prepMs:times.get('promotion.prepared')-times.get('gate.decided'),
        commitMs:times.get('promotion.committed')-times.get('gate.decided')})
    }finally{await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
  }
}
const byMetric=(metric)=>Object.fromEntries(Object.keys(variants).map(name=>[name,samples.filter(s=>s.name===name).map(s=>s[metric]).sort((a,b)=>a-b)[1]]))
console.log(JSON.stringify({node:process.versions.node,kind:'launcher end to end with a metered scripted evaluator; no model service',
  setup:'same fixture, three paired samples with alternating order; prepare and commit timed from accepted gate event',
  samples,medianMs:{wall:byMetric('wallMs'),prep:byMetric('prepMs'),commit:byMetric('commitMs')},witness},null,2))
