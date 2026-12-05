import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {performance} from 'node:perf_hooks'
const [root]=process.argv.slice(2)
if(!root)throw new Error('Provide Alaira checkout')
const {CampaignEvidenceStore}=await import(pathToFileURL(join(resolve(root),'alaira-core/src/tasks/campaign-evidence.ts')).href)
const key={evaluationId:'fixture',partition:'heldIn',taskVersion:'1.0.0',repetition:1,seed:42,
  profileDigest:'a'.repeat(64),comparison:{planDigest:'b'.repeat(64),modelDigest:'c'.repeat(64),evaluatorDigest:'d'.repeat(64)}}
const results=[]
for(const n of [192,1024,4096]){
  const keys=Array.from({length:n},(_,i)=>({...key,taskId:'fixture-'+String(i).padStart(5,'0')}))
  let witness
  const samples=[]
  const arms=[1,3,8]
  for(let pair=0;pair<5;pair++){
    for(let i=0;i<arms.length;i++){
      const width=arms[(i+pair)%arms.length]
      const current=await mkdtemp(join(tmpdir(),'alaira-reservation-benchmark-')),path=join(current,'evidence.sqlite')
      let store=new CampaignEvidenceStore(path)
      try{
        const batches=[]
        for(let j=0;j<n;j+=width)batches.push(keys.slice(j,j+width))
        const start=performance.now()
        for(const batch of batches) {
          if(width===1)store.reserve(batch[0])
          else store.reserveBatch(batch)
        }
        const ms=performance.now()-start
        store.close()
        store=new CampaignEvidenceStore(path)
        const rows=store.read(key.evaluationId)
        assert.deepEqual(rows.map(row=>row.key),keys)
        assert.ok(rows.every(row=>row.state==='reserved'&&row.cost===null))
        const digest=createHash('sha256').update(JSON.stringify(rows)).digest('hex')
        if(witness===undefined)witness=digest
        else assert.equal(digest,witness)
        samples.push({pair:pair+1,width,ms})
      }finally{store.close();await rm(current,{recursive:true,force:true})}
    }
  }
  const median=width=>samples.filter(s=>s.width===width).map(s=>s.ms).sort((a,b)=>a-b)[2]
  results.push({n,medianMs:Object.fromEntries(arms.map(w=>[w,median(w)])),ratios:[median(1)/median(3),median(1)/median(8)],
    evidenceSha256:witness,samples})
}
console.log(JSON.stringify({node:process.versions.node,kind:'durable ready reservations only, no model dispatch or pre-recorded results',
  sqlite:'WAL, synchronous FULL',results},null,2))
