// Contrast the complete in-memory campaign under the same deterministic evaluator and evidence store.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const sha = text => createHash('sha256').update(text).digest('hex')
async function setup(root) {
  const load = f=>import(pathToFileURL(join(resolve(root),'alaira-core/src/tasks',f)).href)
  const [{ CampaignEvaluator },{ parseTaskManifest },{ TaskCatalog },{ splitTaskCatalog }] = await Promise.all([
    load('campaign-evaluator.ts'),load('manifest.ts'),load('catalog.ts'),load('partitions.ts'),
  ])
  const catalog=TaskCatalog.from(Array.from({length:12},(_,i)=>parseTaskManifest({
    suite:'alaira-task-suite',suiteVersion:'1.0.0',version:'1.0.0',id:`bench-${i}`,title:`Fixture task ${i}`,
    modality:'text',input:{instructions:'Return the fixture string.',fixtures:{}},verifier:{kind:'exact-text',expected:'fixture'},
    requires:['text'],metric:{name:'fixture',unit:'ratio'},
  },`bench-${i}`)))
  return {Catalog: CampaignEvaluator,catalog,split:splitTaskCatalog(catalog,{seed:'campaign-fence-bench'})}
}
const [before,after]=await Promise.all(process.argv.slice(2,4).map(setup))
const repetitions=Number(process.argv[4] ?? 1024)
const median = nums=>[...nums].sort((a,b)=>a-b)[Math.floor(nums.length/2)]
const results=[]
for(const extended of [false,true]){
  const run=async ({Catalog,catalog,split})=>{
    const request={provider:'fixture',model:'fixture'}, authority={signal:new AbortController().signal,alive:()=>true}
    const driver={metadata:{apiVersion:1,id:'fixture',kind:'model',tools:'declarative',
      implementation:{name:'fixture',version:'1',...(extended?{deployment:{channel:'stable'}}:{})}}}
    const facts=[]
    const evaluator={fingerprint:()=> 'f'.repeat(64), async evaluate(definition){
      const status=definition.manifest.id.endsWith('1')?'fail':'pass'
      return {cost:{unit:'tokens',total:2,modelCalls:1,complete:true},verification:{status,detail:null,checks:[]},
        usage:{inputTokens:1,outputTokens:1},policyAudit:{state:'complete',violations:0}}
    }}
    const start=performance.now()
    const output=await new Catalog(catalog,evaluator,{read:async()=>[]},{split,repetitions,requireTaskPolicyAudit:true,
      evidence:{evaluationId:'campaign-fence',profileDigest:'a'.repeat(64),store:{
        reserve:key=>facts.push(key),settle:(key,value)=>facts.push(value),read:()=>[],
      }},
    }).evaluateHeldPartitions(driver,request,authority)
    const ms=performance.now()-start
    assert.equal(facts.length,output.executions.required*2)
    return {ms,total:output.executions.required, parity:sha(JSON.stringify([output,facts]))}
  }
  const expected=await run(before)
  assert.equal((await run(after)).parity,expected.parity)
  const samples=[]
  for(let i=0;i<7;i++){
    let base,next
    if(i%2){next=await run(after);base=await run(before)}
    else{base=await run(before);next=await run(after)}
    assert.equal(base.parity,expected.parity)
    assert.equal(next.parity,expected.parity)
    samples.push({before:base.ms,after:next.ms})
  }
  const beforeMs=median(samples.map(x=>x.before)), afterMs=median(samples.map(x=>x.after))
  results.push({extended,executionsPerArm:expected.total,paritySha256:expected.parity,beforeMs,afterMs,speedup:beforeMs/afterMs,samples})
}
console.log(JSON.stringify({node:process.versions.node,measured:'campaign evaluator bookkeeping with a deterministic in-memory evaluator and evidence store; no process, model or disk',repetitions,results},null,2))
