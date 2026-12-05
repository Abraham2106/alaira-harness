import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {performance} from 'node:perf_hooks'
const [checkout]=process.argv.slice(2)
if(!checkout)throw new Error('Provide Alaira checkout')
const {ModelHarnessProfileStore}=await import(pathToFileURL(join(resolve(checkout),'alaira-core/src/userland/profile-store.ts')).href)
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const results=[]
for(const [n,payload] of [[16,128],[128,128],[512,128],[32,512*1024]]){
  const root=await mkdtemp(join(tmpdir(),'alaira-archive-verify-only-'))
  try{
    const source=join(root,'repo'),archive=join(root,'archive')
    await mkdir(join(source,'userland/prompts'),{recursive:true})
    const store=await ModelHarnessProfileStore.open(archive,source)
    const artifacts=[]
    for(let i=0;i<n;i++){
      const path=`userland/prompts/p${i}.txt`, data=i+'\n'+'x'.repeat(payload)
      await writeFile(join(source,path),data)
      artifacts.push({path,digest:sha(data)})
    }
    const profile=await store.register({version:1,identity:{driverId:'fixture',modelId:'archive'},revision:1,artifacts,context:{}})
    // Old verify-only path: resolve profile metadata, then read and hash one complete archive file at a time.
    const before=async()=>{
      const p=await store.get(profile.digest)
      for(const a of p.artifacts)assert.equal(sha(await readFile(join(archive,'artifacts',a.digest))),a.digest)
      return p
    }
    const after=()=>store.resolveByDigest(profile.digest)
    assert.deepEqual(await before(),await after())
    const samples=[]
    for(let pair=0;pair<5;pair++){
      for(const arm of(pair%2?['after','before']:['before','after'])){
        const start=performance.now(),result=await (arm==='before'?before():after()),ms=performance.now()-start
        assert.deepEqual(result,profile)
        samples.push({arm,pair:pair+1,ms})
      }
    }
    const med=arm=>samples.filter(value=>value.arm===arm).map(value=>value.ms).sort((a,b)=>a-b)[2]
    results.push({n,payload,beforeMs:med('before'),afterMs:med('after'),ratio:med('before')/med('after'),digest:profile.digest,samples})
  }finally{await rm(root,{recursive:true,force:true})}
}
console.log(JSON.stringify({node:process.versions.node,kind:'whole archive verification; 4 bounded readers vs sequential allocation',results},null,2))
