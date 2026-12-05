import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp,mkdir,writeFile,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname,join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
const source=resolve(process.argv[2]??'.')
const {loadUserlandOverlays}=await import(pathToFileURL(join(source,'alaira-core/src/userland/loader.ts')).href)
const {ModelHarnessProfileStore}=await import(pathToFileURL(join(source,'alaira-core/src/userland/profile-store.ts')).href)
const cases=[]
for(const n of [16,256]){
  const workspace=await mkdtemp(join(tmpdir(),'alaira-overlay-load-'))
  try{
    const artifacts=[]
    for(let i=0;i<n;i++){
      const path=`userland/prompts/piece-${i}.txt`
      const body=`${i}:${'x'.repeat(8192)}`
      await mkdir(dirname(join(workspace,path)),{recursive:true})
      await writeFile(join(workspace,path),body)
      artifacts.push({path,digest:createHash('sha256').update(body).digest('hex')})
    }
    const store=await ModelHarnessProfileStore.open(join(workspace,'archive'),workspace)
    const profile=await store.archive({version:1,identity:{driverId:'fixture',modelId:'overlay-bench'},revision:1,artifacts,context:{}})
    for(const mounted of [false,true]) {
      const times=[]
      let witness
      for(let run=0;run<7;run++){
        const received=[]
        const context=mounted?{systemPrompt:{section(entry){received.push(entry);return()=>undefined}}}:{}
        const started=performance.now()
        const overlay=await loadUserlandOverlays(context,profile,workspace,{})
        overlay.dispose()
        if(run>0)times.push(performance.now()-started)
        assert.equal(overlay.sections.length,n)
        assert.equal(received.length,mounted?n:0)
        witness=createHash('sha256').update(JSON.stringify({sections:overlay.sections,received})).digest('hex')
      }
      const sorted=[...times].sort((a,b)=>a-b)
      cases.push({artifactCount:n,mounted,samplesMs:times,medianMs:(sorted[2]+sorted[3])/2,witness})
    }
  }finally{await rm(workspace,{recursive:true,force:true})}
}
console.log(JSON.stringify({node:process.versions.node,kind:'overlay verification, staging and disposal; no model',cases},null,2))
