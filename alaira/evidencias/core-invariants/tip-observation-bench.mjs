import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {performance} from 'node:perf_hooks'
const [checkout]=process.argv.slice(2)
if(!checkout)throw new Error('Provide Alaira checkout')
const {ExperimentLedger}=await import(pathToFileURL(join(resolve(checkout),'alaira-core/src/ledger/ledger.ts')).href)
const z='0'.repeat(64), at='1970-01-01T00:00:00.000Z'
const entry={roundId:'round-1',candidateId:'fixture',diffDigest:z,
  auditRecord:{runId:'run-1',driverId:'driver-1',origin:'evaluation',phase:'completed',at,native:{engine:'fixture',version:'1'}},
  partitionMetrics:{heldIn:{meanP:0.8,cost:12,violations:0},heldOut:{meanP:0.7,cost:11,violations:0}},
  gateVersion:'fixture',driverVersion:'1',driverFingerprint:z,seeds:{heldIn:z,heldOut:z,sealed:z},
  decision:'reject',reasonCodes:['R1']}
const findings=[]
for(const n of [1024,8192]){
  const root=await mkdtemp(join(tmpdir(),'alaira-tip-observation-')), path=join(root,'experiment.sqlite')
  const ledger=await ExperimentLedger.open(path,n)
  try{
    for(let i=0;i<n;i++)ledger.appendCandidate({...entry,candidateId:'fixture-'+i})
    const scan=()=>{const row=ledger.read().at(-1);return {sequence:row.sequence,digest:row.digest}}
    const queries={scan,tip:()=>ledger.readTip()},target=scan()
    assert.equal(target.sequence,n);assert.deepEqual(queries.tip(),target)
    const samples=[]
    const repeats=n===1024?24:12
    for(let pair=0;pair<5;pair++){
      for(const arm of(pair%2?['tip','scan']:['scan','tip'])){
        const start=performance.now()
        let result
        for(let i=0;i<repeats;i++)result=queries[arm]()
        const ms=performance.now()-start
        assert.deepEqual(result,target)
        samples.push({pair:pair+1,arm,ms})
      }
    }
    const median=arm=>samples.filter(x=>x.arm===arm).map(x=>x.ms).sort((a,b)=>a-b)[2]
    findings.push({n,repeats,scanMs:median('scan')/repeats,tipMs:median('tip')/repeats,
      ratio:median('scan')/median('tip'),witness:target,samples})
  }finally{ledger.close();await rm(root,{recursive:true,force:true})}
}
console.log(JSON.stringify({node:process.versions.node,kind:'verified identical ledger tip, full-read projection vs. stable connection cache',findings},null,2))
