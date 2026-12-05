import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {performance} from 'node:perf_hooks'
const [checkout]=process.argv.slice(2)
if(!checkout)throw new Error('Provide Alaira checkout')
const local=f=>import(pathToFileURL(join(resolve(checkout),'alaira-core/src',f)).href)
const [{ModelHarnessProfileStore},{profilePersonaSuffix,profilePatchText,collectProfilePersonaSuffix},
  {projectEditableFiles,createEditableProposerProjection}]=await Promise.all([
  local('userland/profile-store.ts'),local('hosts/dsh-sdk/profile-patch.ts'),local('proposer/contracts.ts'),
])
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const policy={manifestId:'fixture',manifestDigest:'0'.repeat(64),editablePaths:['userland/prompts'],
  fixedLoadout:{prompts:[],tools:[],guards:[]},budget:{maxFilesChanged:1,maxDiffBytes:4096,maxFileBytes:4096}}
const results=[]
for(const n of [16,128,512]){
  const root=await mkdtemp(join(tmpdir(),'alaira-profile-projections-'))
  try{
    const workspace=join(root,'source'), snapshots=join(root,'snapshots')
    await mkdir(join(workspace,'userland/prompts'),{recursive:true})
    const store=await ModelHarnessProfileStore.open(join(root,'profiles'),workspace)
    const artifacts=[]
    for(let i=n-1;i>=0;i--){
      const path=`userland/prompts/p${String(i).padStart(4,'0')}.txt`
      const content=`Fixture direction ${i}.\r\n`
      await writeFile(join(workspace,path),content)
      artifacts.push({path,digest:sha(content)})
    }
    const revision=await store.register({version:1,identity:{driverId:'fixture',modelId:'offline'},revision:1,artifacts,context:{}})
    const beforeDsh=()=>store.withSnapshot(revision.digest,snapshots,async (root,p)=>profilePatchText(profilePersonaSuffix(root,p.artifacts)))
    const afterDsh=async()=>profilePatchText((await store.reduceVerifiedArtifacts(revision.digest,collectProfilePersonaSuffix(),
      (s,artifact,bytes)=>{s.add(artifact.path,bytes);return s})).finish())
    const beforeEdit=()=>store.withSnapshot(revision.digest,snapshots,async (root,p)=>{
      const inputs=[]
      for(const a of p.artifacts)inputs.push({relativePath:a.path,digest:a.digest,content:await readFile(join(root,a.path),'utf8')})
      return projectEditableFiles(inputs,policy)
    })
    const afterEdit=async()=>(await store.reduceVerifiedArtifacts(revision.digest,createEditableProposerProjection(policy),
      (s,artifact,bytes)=>{s.addVerifiedBytes(artifact,bytes);return s})).finish()
    for(const [scope,before,after] of [['baseline-patch',beforeDsh,afterDsh],['editable-projection',beforeEdit,afterEdit]]){
      const expected=await before()
      assert.deepEqual(await after(),expected)
      const samples=[]
      for(let pair=0;pair<5;pair++){
        for(const arm of(pair%2?['after','before']:['before','after'])){
          const start=performance.now(), observed=await (arm==='before'?before():after()),ms=performance.now()-start
          assert.deepEqual(observed,expected)
          samples.push({pair:pair+1,arm,ms})
        }
      }
      const med=arm=>samples.filter(r=>r.arm===arm).map(r=>r.ms).sort((x,y)=>x-y)[2]
      results.push({n,scope,beforeMs:med('before'),afterMs:med('after'),ratio:med('before')/med('after'),
        outputSha256:sha(typeof expected==='string'?expected:JSON.stringify(expected)),samples})
    }
  }finally{await rm(root,{recursive:true,force:true})}
}
console.log(JSON.stringify({node:process.versions.node,kind:'exact patch and context projection only, with full archive verification on every call',results},null,2))
