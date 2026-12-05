import { performance } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const [before,after]=await Promise.all(process.argv.slice(2).map(p=>import(pathToFileURL(p).href)))
const root=await mkdtemp(join(tmpdir(),'alaira-ledger-benchmark-'))
const zero='0'.repeat(64), samples=3, sizes=[100,500,1200], now='1970-01-01T00:00:00.000Z'
const entry={roundId:'round',candidateId:'candidate',diffDigest:zero,
 auditRecord:{runId:'test',driverId:'fixture',origin:'evaluation',phase:'completed',at:now,native:{engine:'fixture',version:'1'}},
 partitionMetrics:{heldIn:{meanP:.5,cost:1,violations:0},heldOut:{meanP:.5,cost:1,violations:0}},
 gateVersion:'gamma-3',driverVersion:'1',driverFingerprint:zero,seeds:{heldIn:zero,heldOut:zero,sealed:zero},decision:'reject',reasonCodes:['R1']}
const results=[]
try {
 for(const size of sizes){
  const byArm={before:[],after:[]}
  for(let i=0;i<samples;i++)for(const [name,{ExperimentLedger}] of i%2?[['after',after],['before',before]]:[['before',before],['after',after]]){
   const db=await ExperimentLedger.open(join(root,`${name}-${size}-${i}.sqlite`),size)
   try {
    let digest=zero
    const start=performance.now()
    for(let j=0;j<size;j++){
     const status=db.appendCandidate({...entry,candidateId:'candidate-'+j},digest)
     assert.equal(status.sequence,j+1)
     assert.equal(status.previous,digest)
     digest=status.digest
    }
    const elapsedMs=performance.now()-start
    const rows=db.read()
    assert.equal(rows.length,size)
    assert.equal(rows.at(-1).digest,digest)
    byArm[name].push(elapsedMs)
   }finally{db.close()}
  }
  const median=a=>a.slice().sort((a,b)=>a-b)[1]
  results.push({size,samplesByArm:byArm,medianMs:{before:median(byArm.before),after:median(byArm.after)}})
 }
 console.log(JSON.stringify({kind:'SQLite WAL, synchronous=FULL, synthetic ledger records, no model',node:process.versions.node,samplesPerArm:samples,results},null,2))
}finally{await rm(root,{recursive:true,force:true})}
