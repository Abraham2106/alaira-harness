// Same encoded receipt and decoded observations on both arms, without storage or model calls.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const [before,after]=await Promise.all(process.argv.slice(2,4).map(root=>
  import(pathToFileURL(join(resolve(root),'alaira-core/src/tasks/sealed-receipt.ts')).href)))
const sha='a'.repeat(64)
const median=xs=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)]
const results=[]
for(const n of [1024,8192]){
  const outcomes=Array.from({length:n},(_,i)=>({ repetition:i+1,status:i%2?'fail':'pass',score:i%2?0:1 }))
  const base={checkpointId:'fixture',taskRefDigest:sha,profileDigest:sha,driverVersion:'1',driverFingerprint:sha,
    cost:{unit:'tokens',total:n*2,modelCalls:n,complete:true},executions:{required:n,completed:n,withinLimits:n,errorOrUnsupported:0},
    comparison:{planDigest:sha,modelDigest:sha,evaluatorDigest:sha,nativeModelIdentity:{source:'requested-only'}},outcomes}
  for(const [status, method, body] of [
    ['completed','parseSealedCheckpointReceipt',{result:{...base,metrics:{meanP:.5,cost:2,violations:0}}}],
    ['failed','parseSealedCheckpointFailureReceipt',{failure:{...base,failureCode:'BACKEND_DRIFT'}}],
  ]){
    const encoded=JSON.stringify({status,...body})
    const original=before[method](encoded)
    assert.deepEqual(after[method](encoded),original)
    for(let i=0;i<10;i++){before[method](encoded);after[method](encoded)}
    const run=which=>{
      let total=0
      const start=performance.now()
      for(let i=0;i<35;i++)total+=which[method](encoded).outcomes.length
      const ms=performance.now()-start
      assert.equal(total,n*35)
      return ms
    }
    const samples=[]
    for(let i=0;i<7;i++){
      let old,next
      if(i%2){next=run(after);old=run(before)}
      else{old=run(before);next=run(after)}
      samples.push({before:old,after:next})
    }
    const beforeMs=median(samples.map(x=>x.before)),afterMs=median(samples.map(x=>x.after))
    results.push({n,status,beforeMs,afterMs,speedup:beforeMs/afterMs,
      paritySha256:createHash('sha256').update(JSON.stringify(original)).digest('hex'),samples})
  }
}
console.log(JSON.stringify({node:process.versions.node,receiptsPerSample:35,measured:'in-memory decoding with actual receipt validation',realModelRuns:0,results},null,2))
