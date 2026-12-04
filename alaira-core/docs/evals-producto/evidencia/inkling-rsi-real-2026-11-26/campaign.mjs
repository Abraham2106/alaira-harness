import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {runCampaignFromConfig} from 'file:///C:/ah/wt/alaira-evals/src/launcher/compose.ts'
import {parseLauncherConfig} from 'file:///C:/ah/wt/alaira-evals/src/launcher/config.ts'
import {evaluateTaskInVerifierChild} from 'file:///C:/ah/wt/alaira-evals/src/tasks/verifier-child-runner.ts'
const base='C:/ah/wt/alaira-evals/test/fixtures/launcher'
const root='${USERPROFILE}/AppData/Local/Temp/alaira-inkling-model-proposer-retry2'
mkdirSync(root,{recursive:true})
const requests=[]
const evaluator={
 fingerprint(){return createHash('sha256').update('openrouter-inkling-diagnostic-v1:temperature0:2048').digest('hex')},
 async evaluate(def,_driver,req,authority,options){
  const patch=JSON.parse(readFileSync(options.patches[0],'utf8'))
  const system=Object.entries(patch.files).map(([name,text])=>name+'\n'+text).join('\n')
  const r=await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer '+process.env.OPENROUTER_API_KEY,'content-type':'application/json'},body:JSON.stringify({model:req.model,temperature:0,max_tokens:2048,messages:[{role:'system',content:system},{role:'user',content:def.manifest.input.instructions}]}),signal:AbortSignal.any([authority.signal,AbortSignal.timeout(180000)])})
  if(!r.ok)throw new Error('OpenRouter HTTP '+r.status)
  const data=await r.json(), choice=data.choices?.[0], content=choice?.message?.content
  const inputTokens=data.usage?.prompt_tokens,outputTokens=data.usage?.completion_tokens
  if(typeof content!=='string'||choice.finish_reason!=='stop'||!Number.isSafeInteger(inputTokens)||!Number.isSafeInteger(outputTokens)) throw new Error('incomplete model response')
  const verification=await evaluateTaskInVerifierChild(def,{text:content})
  requests.push({taskId:def.manifest.id,profileDigest:patch.profileDigest,model:data.model,usage:data.usage,finish:choice.finish_reason,verification:verification.status})
  writeFileSync(join(root,'requests.json'),JSON.stringify(requests,null,2))
  console.log(JSON.stringify({calls:requests.length,task:def.manifest.id,status:verification.status}))
  return {verification,usage:{inputTokens,outputTokens},cost:{unit:'tokens',total:inputTokens+outputTokens,modelCalls:1,complete:true}}
 }
}
const config={version:1,campaignId:'inkling-scripted-candidate',enabled:true,
 roots:{evaluator:join(root,'evaluator'),proposer:join(root,'proposer')},
 host:{kind:'dsh-sdk',command:join(base,'scripted-runtime.mjs')},
 model:{provider:'openrouter',model:'thinkingmachines/inkling-2-small'},
 gpu:{vendor:'nvidia',allowFallback:false,lockPath:join(root,'gpu.lock')},
 loop:{maxRounds:2,candidateCount:1,tauPar:1},gate:{rho:10},events:{jsonl:true},
 run:{goal:'make status tasks pass',catalogDirectory:join(base,'catalog'),partitionSeed:'launcher-seed',repetitions:1,
 harnessProfile:join(base,'harness-profile.json'),baseProfileDirectory:'${USERPROFILE}/AppData/Local/Temp/alaira-inkling-bad-base',
 identity:{driverId:'inkling-diagnostic',modelId:'thinkingmachines/inkling-2-small'},markActor:'alaira-launcher',
 proposer:{kind:'openrouter',model:'thinkingmachines/inkling-2-small',maxTokens:8192}}}
const result=await runCampaignFromConfig(parseLauncherConfig(JSON.stringify(config)),{evaluator})
writeFileSync(join(root,'result.json'),JSON.stringify(result,null,2))
console.log(JSON.stringify({done:true,reason:result.result.stopReason,before:result.profileBefore,after:result.profileAfter,calls:requests.length}))




