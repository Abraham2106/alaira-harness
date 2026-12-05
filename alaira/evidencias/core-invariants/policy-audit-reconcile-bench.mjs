import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {performance} from 'node:perf_hooks'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const [b,a]=process.argv.slice(2)
if(!b||!a)throw new Error('Provide baseline and current TypeScript reconciliation modules')
const arms={before:(await import(pathToFileURL(resolve(b)).href)).reconcileEvaluationAudit,after:(await import(pathToFileURL(resolve(a)).href)).reconcileEvaluationAudit}
const scope={session:'target',actor:'host',policy:'base'}
const act='model/'+'a'.repeat(24)
const fact=(operation,phase,result,overrides={})=>({...scope,origin:'evaluation',action:'read',operation,phase,result,...overrides})
const admission=fact('admission','decision','allow',{action:'session-admission'})
const model=[fact('model','decision','allow',{action:act}),fact('model','outcome','success',{action:act})]
const tool=[fact('tool','decision','allow'),fact('tool','outcome','success')]
const records=facts=>facts.map((fact,i)=>({version:1,sequence:i+1,fact}))
let seed=0x7f647a58
const next=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n}
const results=[]
let finiteComparisons=0
// The fold receives verified ledger rows in production. These are fixtures for the fold alone.
const universe=[admission,...model,...tool,
  fact('model','outcome','deny',{session:'foreign'}),fact('tool','decision','deny',{session:undefined}),
  fact('tool','outcome','unavailable'),fact('tool','approval','allow'),
  fact('tool','decision','deny'),fact('tool','outcome','deny'),
  fact('tool','outcome','success',{policy:'other'}),
  fact('extra','outcome','cancelled',{session:'foreign'})]
function enumerate(prefix,remaining){
  const r=records(prefix)
  assert.deepEqual(arms.after(r,scope),arms.before(r,scope))
  finiteComparisons++
  if(remaining>0)for(const candidate of universe)enumerate([...prefix,candidate],remaining-1)
}
enumerate([],4)
for(let j=0;j<20_000;j++){
  const r=records(Array.from({length:next(21)},()=>universe[next(universe.length)]))
  assert.deepEqual(arms.after(r,scope),arms.before(r,scope))
}
for(const [n,density] of [[1024,'sparse'],[8192,'sparse'],[32768,'sparse'],[8192,'dense']]){
  const extra=density==='sparse'
    ?Array.from({length:n},(_,i)=>fact('unrelated-'+i,'decision','deny',{session:'s'+i%31}))
    :Array.from({length:n},(_,i)=>fact('scoped-'+Math.floor(i/2),i%2?'outcome':'decision',i%2?'success':'allow'))
  const r=records([admission,...model,...tool,...extra])
  const witness=arms.before(r,scope)
  assert.deepEqual(witness,{state:'reconciled',violations:0,completedModelStreams:1,settledTools:density==='sparse'?1:1+n/2})
  const repeats=n<=1024?200:n<=8192?40:10,samples=[]
  for(let pair=0;pair<5;pair++){
    for(const arm of(pair%2?['after','before']:['before','after'])){
      global.gc?.()
      const t=performance.now()
      let last
      for(let i=0;i<repeats;i++)last=arms[arm](r,scope)
      const ms=performance.now()-t
      assert.deepEqual(last,witness)
      samples.push({arm,pair:pair+1,elapsedMs:ms})
    }
  }
  const med=arm=>samples.filter(v=>v.arm===arm).map(v=>v.elapsedMs).sort((x,y)=>x-y)[2]
  results.push({n,density,repeats,beforeMs:med('before'),afterMs:med('after'),speedRatio:med('before')/med('after'),samples,
    witnessSha256:createHash('sha256').update(JSON.stringify(witness)).digest('hex')})
}
console.log(JSON.stringify({node:process.versions.node,generatedComparisons:20_000,finiteComparisons,kind:'scoped reconciliation fold only; full ledger verification is unchanged',results},null,2))
