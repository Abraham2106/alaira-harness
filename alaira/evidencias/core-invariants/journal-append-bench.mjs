import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
const source=resolve(process.argv[2]??'.')
const sizes=(process.argv[3]??'256,1024,4096').split(',').map(Number)
const { SelfImprovingJournal } = await import(pathToFileURL(join(source,'alaira-core/src/loop/journal.ts')).href)
const results=[]
for(const size of sizes) {
  const times=[]
  let witness
  for(let repeat=0;repeat<3;repeat++){
    const dir=await mkdtemp(join(tmpdir(),'alaira-journal-bench-'))
    const path=join(dir,'journal.sqlite')
    let journal=await SelfImprovingJournal.open(path)
    try {
      const at=performance.now()
      for(let i=0;i<size;i++) {
        const roundNumber=Math.floor(i/4)+1
        journal.appendStep('bench',roundNumber,'evaluate',{id:i,plan:'a'.repeat(64),usage:{in:3,out:4},flags:['local','fixture']})
      }
      times.push(performance.now()-at)
      journal.close()
      journal=await SelfImprovingJournal.open(path)
      const rows=journal.readSteps()
      assert.equal(rows.length,size)
      witness=createHash('sha256').update(JSON.stringify(rows.map(({sequence,campaignId,roundNumber,step,payload:{digest:_digest,...payload}})=>({
        sequence,campaignId,roundNumber,step,payload
      })))).digest('hex')
    } finally { journal.close(); await rm(dir,{recursive:true,force:true}) }
  }
  results.push({size,samplesMs:times,medianMs:[...times].sort((a,b)=>a-b)[1],witness})
}
console.log(JSON.stringify({node:process.versions.node,kind:'append-only campaign SQLite journal; 3 independent files per size, reopen verifies full content',results},null,2))
