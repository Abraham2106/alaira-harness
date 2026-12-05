import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir,mkdtemp,readFile,rm,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
const checkout=resolve(process.argv[2]??'.')
const { ModelHarnessProfileStore }=await import(pathToFileURL(join(checkout,'alaira-core/src/userland/profile-store.ts')).href)
const sizes=(process.argv[3]??'8,128,512').split(',').map(Number)
const results=[]
for(const count of sizes){
  const root=await mkdtemp(join(tmpdir(),'alaira-profile-bench-'))
  try{
    const store=await ModelHarnessProfileStore.open(join(root,'store'),root)
    const artifacts=[]
    for(let i=0;i<count;i++){
      const path=`userland/prompts/group-${Math.floor(i/16)}/artifact-${String(i).padStart(5,'0')}.txt`
      const body=Buffer.alloc(32768,97+(i%20))
      body.writeUInt32LE(i)
      await mkdir(join(root,...path.split('/').slice(0,-1)),{recursive:true})
      await writeFile(join(root,...path.split('/')),body)
      artifacts.push({path,digest:createHash('sha256').update(body).digest('hex')})
    }
    const profile=await store.register({version:1,identity:{driverId:'offline-bench',modelId:'profile-bench'},revision:1,artifacts,context:{}})
    const temp=join(root,'temp')
    const timesMs=[]
    for(let pass=0;pass<7;pass++){
      const before=performance.now()
      await store.withSnapshot(profile.digest,temp,async()=>{})
      if(pass>0)timesMs.push(performance.now()-before)
    }
    const verification=await store.withSnapshot(profile.digest,temp,async(stage,revision)=>{
      assert.equal(revision.digest,profile.digest)
      const witness=createHash('sha256')
      for(const {path,digest} of artifacts){
        const copied=createHash('sha256').update(await readFile(join(stage,...path.split('/')))).digest('hex')
        assert.equal(copied,digest)
        witness.update(path).update(copied)
      }
      return witness.digest('hex')
    })
    const sorted=[...timesMs].sort((a,b)=>a-b)
    results.push({count,bytesPerArtifact:32768,timesMs,medianMs:(sorted[2]+sorted[3])/2,
      profileDigest:profile.digest,fullSnapshotWitness:verification})
  }finally{await rm(root,{recursive:true,force:true})}
}
console.log(JSON.stringify({node:process.versions.node,kind:'full profile snapshot, verification plus writes and cleanup, check of bytes outside the timed region',results},null,2))
