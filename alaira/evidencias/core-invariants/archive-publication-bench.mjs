import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp,mkdir,writeFile,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname,join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
const source=resolve(process.argv[2]??'.')
const {ModelHarnessProfileStore}=await import(pathToFileURL(join(source,'alaira-core/src/userland/profile-store.ts')).href)
const samples=[]
for(const n of [16,128]){
  const root=await mkdtemp(join(tmpdir(),'alaira-archive-publication-'))
  try{
    const artifacts=[]
    for(let i=0;i<n;i++){
      const path='userland/prompts/'+i+'.txt'
      const bytes=Buffer.alloc(16384,97+i%20)
      bytes.writeUInt32LE(i)
      await mkdir(dirname(join(root,path)),{recursive:true})
      await writeFile(join(root,path),bytes)
      artifacts.push({path,digest:createHash('sha256').update(bytes).digest('hex')})
    }
    const freshMs=[],existingMs=[]
    let digests
    for(let pass=0;pass<6;pass++){
      const store=await ModelHarnessProfileStore.open(join(root,'db-'+pass),root)
      const input={version:1,identity:{driverId:'fixture',modelId:'archive-bench'},artifacts,context:{}}
      const start=performance.now()
      const first=await store.archive({...input,revision:1})
      const middle=performance.now()
      const second=await store.archive({...input,revision:2})
      const end=performance.now()
      assert.deepEqual(await store.resolveByDigest(first.digest),first)
      assert.deepEqual(await store.resolveByDigest(second.digest),second)
      digests=[first.digest,second.digest]
      if(pass>0){freshMs.push(middle-start);existingMs.push(end-middle)}
    }
    const median=times=>[...times].sort((a,b)=>a-b)[2]
    samples.push({n,digests,freshMs,existingMs,freshMedian:median(freshMs),existingMedian:median(existingMs)})
  }finally{await rm(root,{recursive:true,force:true})}
}
console.log(JSON.stringify({node:process.versions.node,kind:'archive first publication and next revision with shared content, five samples each after warm-up; no models',samples},null,2))
