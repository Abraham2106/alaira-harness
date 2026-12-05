import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {createHash} from 'node:crypto'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const [source,compiled,bundle]=process.argv.slice(2).map(path=>resolve(path))
if(!source||!compiled)throw new Error('Pass alaira-core source and offline build output')
const imp=(root,path)=>import(pathToFileURL(join(root,path)).href)
const [{parseTaskManifest},{evaluateTaskInVerifierChild:interpret},{evaluateTaskInVerifierChild:emit}]=await Promise.all([
  imp(source,'src/tasks/manifest.ts'),imp(source,'src/tasks/verifier-child-runner.ts'),imp(compiled,'src/tasks/verifier-child-runner.js'),
])
const variants=[
  {verifier:{kind:'exact-text',expected:'ok'},artifact:{text:'ok'}},
  {verifier:{kind:'exact-text',expected:'ok'},artifact:{text:'no'}},
  {verifier:{kind:'exact-text',expected:'read\n'},artifact:{text:'read\r\n'}},
  {verifier:{kind:'json-subset',expected:{status:'ok'}},artifact:{text:'{"status":"ok","count":2}'}},
  {verifier:{kind:'json-subset',expected:{status:'ok'}},artifact:{text:'malformed fragment'}},
  {verifier:{kind:'exact-text',expected:'ok'},artifact:{text:42}},
].map(({verifier,artifact},i)=>({
  task:parseTaskManifest({suite:'alaira-task-suite',suiteVersion:'1.0.0',id:`verifier-${i+1}`,version:'1.0.0',
    title:'Isolated verifier parity',modality:'text',input:{instructions:'Use deterministic fixture.',fixtures:{}},
    verifier,metric:{name:'fixture',unit:'ratio'},requires:['text']},'verifier-build-fixture'),
  artifact,
}))
const arms={source:interpret,compiled:emit}
if(bundle) arms.bundled=(task,artifact)=>emit(task,artifact,{childModule:bundle})
const samples=[]
let witness
for(let pair=0;pair<=5;pair++){
  const keys=Object.keys(arms)
  for(let i=0;i<keys.length;i++){
    const arm=keys[(i+pair)%keys.length]
    const start=performance.now(),out=[]
    for(const {task,artifact} of variants)out.push(await arms[arm](task,artifact))
    const elapsedMs=performance.now()-start
    if(witness===undefined)witness=out
    else assert.deepEqual(out,witness)
    if(pair>0)samples.push({pair,arm,elapsedMs})
  }
}
assert.ok(witness.some(r=>r.status==='pass')&&witness.some(r=>r.status==='fail')&&witness.some(r=>r.status==='error'))
const med=arm=>samples.filter(s=>s.arm===arm).map(s=>s.elapsedMs).sort((x,y)=>x-y)[2]
console.log(JSON.stringify({node:process.versions.node,kind:'same verifier, fresh child, compared local build planes',
  samples,sourceMs:med('source'),compiledMs:med('compiled'),speedRatio:med('source')/med('compiled'),
  ...(bundle?{bundledMs:med('bundled'),bundleVsCompiled:med('compiled')/med('bundled')}:{}),
  receiptSha256:createHash('sha256').update(JSON.stringify(witness)).digest('hex'),
  observations:samples.length*variants.length,classifications:witness.map(r=>r.status),realModelRuns:0},null,2))
