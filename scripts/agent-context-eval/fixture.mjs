/** Deterministic fake model inputs; no user prompts, private sessions or provider. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
const root = resolve('.probe')
const suite = join(root, 'suite'), reserved = join(root, 'reserved')
for (const x of [suite, reserved, join(suite, 'samples'), join(suite, 'rubrics')]) mkdirSync(x,{recursive:true})
const put=(path,data)=>writeFileSync(path,JSON.stringify(data))
const manifest=(id,answer)=>({suite:'alaira-task-suite',suiteVersion:'1.0.0',id,version:'1.0.0',
  title:id,modality:'text',input:{instructions:'HIDDEN_FIXTURE_PROMPT_SENTINEL '+id,fixtures:{'case.txt':id}},
  verifier:{kind:'exact-text',expected:answer,normalize:'none'},requires:['text']})
for(const [id,answer] of [['improve-case','current-answer'],['regress-case','prior-answer']]){
  put(join(suite,id+'.task.json'),manifest(id,answer))
  put(join(suite,id+'.case.json'),{format:'alaira-product-case',formatVersion:1,taskId:id,taskVersion:'1.0.0',family:'F1',
    category:'typical',split:'dev',critical:false,smoke:false,groupId:id,origin:'authored',status:'draft',author:'agent:fixture'})
  put(join(suite,'samples',id+'.samples.json'),{format:'alaira-case-samples',formatVersion:1,
    correct:[{text:answer}],incorrect:[{text:'wrong other text'},{text:'another wrong other text'}],cheating:[{text:'unrelated text'}]})
}
put(join(reserved,'reserved-only.task.json'),manifest('reserved-failure-sentinel','out-of-scope'))
put(join(suite,'policy.json'),{version:1,status:'draft',repetitions:1,total:{floor:0.8,mode:'point'},families:[],maxUnknownRate:0.1,smokeMinPassed:1})
for(const runId of ['earlier','current']){
  put(join(root,runId+'.json'),{version:1,runId,roots:{evaluator:join(root,'evaluator')},suiteDirectory:suite,
    reservedCatalogDirectory:reserved,host:{kind:'dsh-sdk',command:resolve('alaira-core/test/hosts/fake-dsh.mjs')},
    variants:[{key:'a',provider:'local',model:'fixture-model',pricing:{kind:'api',currency:'USD',inputPerMTok:1,
      outputPerMTok:2,asOf:'2026-11-24',source:'eval-fixture'}}]})
}
