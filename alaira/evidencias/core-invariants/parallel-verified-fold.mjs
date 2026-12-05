// Compare verified projections of exact same archive under serial and bounded grouped readers.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir,mkdtemp,rm,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [before,after] = await Promise.all(process.argv.slice(2,4).map(path=>
  import(pathToFileURL(join(resolve(path),'alaira-core/src/userland/profile-store.ts')).href)))
const median = values => [...values].sort((a,b)=>a-b)[Math.floor(values.length/2)]
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const root = await mkdtemp(join(tmpdir(),'alaira-parallel-fold-fixture-'))
try {
  const results = []
  for (const [label,n,large] of [['tiny',16,0],['small',128,0],['many',512,0],['mixed',192,3],['large',24,24]]) {
    const source=join(root,label), archive=join(source,'archive')
    await mkdir(join(source,'userland/prompts'),{recursive:true})
    const artifacts = []
    for (let i=0;i<n;i++) {
      const path=`userland/prompts/p${String(i).padStart(4,'0')}.txt`
      const bytes=i % Math.max(1,Math.floor(n/(large || 1))) === 0 && large > 0
        ? Buffer.alloc(512*1024,i) : Buffer.from(`Fixture ${i}: verify every byte.\n`)
      await writeFile(join(source,path),bytes)
      artifacts.push({path,digest:digest(bytes)})
    }
    const oldStore=await before.ModelHarnessProfileStore.open(archive,source)
    const profile=await oldStore.archive({version:1,identity:{driverId:'fixture',modelId:label},revision:1,artifacts,context:{}})
    const newStore=await after.ModelHarnessProfileStore.open(archive,source)
    const run=async store=>{
      const sha=createHash('sha256'), start=performance.now()
      const found=await store.reduceVerifiedArtifacts(profile.digest,0,(count,artifact,bytes)=>{
        sha.update(artifact.path); sha.update(bytes); return count+1
      })
      const ms=performance.now()-start
      assert.equal(found,n)
      return {ms, sha256:sha.digest('hex')}
    }
    const expected=(await run(oldStore)).sha256
    assert.equal((await run(newStore)).sha256,expected)
    const samples=[]
    for (let i=0;i<7;i++) {
      let old,newer
      if(i%2){newer=await run(newStore);old=await run(oldStore)}
      else {old=await run(oldStore);newer=await run(newStore)}
      assert.equal(newer.sha256,expected)
      assert.equal(old.sha256,expected)
      samples.push({before:old.ms,after:newer.ms})
    }
    const beforeMs=median(samples.map(x=>x.before)), afterMs=median(samples.map(x=>x.after))
    results.push({label,n,large,beforeMs,afterMs,speedup:beforeMs/afterMs,sha256:expected,samples})
  }
  console.log(JSON.stringify({node:process.versions.node,measured:'verified artifact projection, no snapshots, launches or real model',results},null,2))
} finally { await rm(root,{recursive:true,force:true}) }
