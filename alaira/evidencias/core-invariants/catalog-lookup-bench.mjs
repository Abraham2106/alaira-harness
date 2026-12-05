import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
const root = resolve(process.argv[2] ?? '.')
const { TaskCatalog, loadTaskCatalog } = await import(pathToFileURL(join(root,'alaira-core/src/tasks/catalog.ts')).href)
const { splitTaskCatalog, verifiedTaskPartitionSplit, resolvePartitionTask } = await import(pathToFileURL(join(root,'alaira-core/src/tasks/partitions.ts')).href)
const { hashValue } = await import(pathToFileURL(join(root,'alaira-core/src/tasks/canonical.ts')).href)
const [fixture] = loadTaskCatalog(join(root,'alaira-core/tasks')).list()
const results = []
function timed(run,times=5){
  run()
  const samples=[]
  let witness
  for (let iteration=0; iteration<times;iteration++){
    const at=performance.now()
    witness=run()
    samples.push(performance.now()-at)
  }
  samples.sort((a,b)=>a-b)
  return {medianMs:samples[Math.floor(times/2)],witness}
}
for (const size of [64,1024,8192]) {
  const definitions=Array.from({length:size},(_,index)=>{
    const id='bench-'+String(index).padStart(6,'0')
    return {...fixture,manifest:{...fixture.manifest,id},manifestHash:hashValue({benchmarkId:id,fixture:fixture.manifestHash})}
  })
  let catalog
  const build=timed(()=>{catalog=TaskCatalog.from(definitions);return catalog.hash},3)
  const split=splitTaskCatalog(catalog,{seed:'catalog-path-bench'})
  const refs=[...split.heldIn.tasks,...split.heldOut.tasks,...split.sealed.tasks]
  const lookup = timed(()=>{
    let sum=0
    for (const ref of refs) sum+=resolvePartitionTask(catalog,ref).manifest.id.charCodeAt(11)
    return sum
  })
  const warm = timed(()=>verifiedTaskPartitionSplit(catalog,split).splitsHash)
  const detached = timed(()=>verifiedTaskPartitionSplit(catalog,structuredClone(split)).splitsHash)
  results.push({size,build,lookup,warm,detached})
}
console.log(JSON.stringify({node:process.versions.node,units:'median milliseconds; one full local lookup/verification per sample; no inference',results},null,2))
