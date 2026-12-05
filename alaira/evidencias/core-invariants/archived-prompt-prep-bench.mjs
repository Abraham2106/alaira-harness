// Pair archived candidate preparation with and without rereading candidate source files.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [old, next] = await Promise.all(process.argv.slice(2,4).map(async root => {
  const load = file => import(pathToFileURL(join(resolve(root), 'alaira-core/src', file)).href)
  const [store, patch] = await Promise.all([load('userland/profile-store.ts'), load('hosts/dsh-sdk/profile-patch.ts')])
  return { ...store, ...patch }
}))
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const median = xs => [...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)]
const tmp = await mkdtemp(join(tmpdir(),'alaira-archived-prompt-bench-'))
try {
  const rows = []
  for (const count of [128,512]) {
    const source = join(tmp,`source-${count}`)
    await mkdir(join(source,'userland/prompts'), { recursive:true })
    const artifacts = []
    for (let i=0; i<count; i++) {
      const path = `userland/prompts/p${String(i).padStart(3, '0')}.txt`
      const content = `Fixture ${i}.\n`
      await writeFile(join(source,path), content)
      artifacts.push({ path, digest:digest(content) })
    }
    const profile = { version:1, identity:{ driverId:'fixture',modelId:'archived-prompt-bench' }, revision:1, artifacts, context:{} }
    const measure = async (modified,i) => {
      const side = modified ? next : old
      const root = join(tmp,`${count}-${modified}-${i}`)
      const store = await side.ModelHarnessProfileStore.open(root,source)
      let text, archived, stagedPath
      const started = performance.now()
      if (!modified) {
        archived = await store.archive(profile,source)
        const stage = join(source,'.alaira')
        await mkdir(stage,{recursive:true})
        stagedPath = join(stage,`profile-${i}.yml`)
        await side.writeProfilePatch(source,archived.artifacts,stagedPath)
      } else {
        const result = await store.archiveWithProjection(profile,source,side.collectProfilePersonaSuffix(),(projection,artifact,bytes)=>{
          projection.add(artifact.path,bytes)
          return projection
        })
        text = side.profilePatchText(result.projection.finish())
        archived = result.profile
      }
      const ms = performance.now()-started
      if (stagedPath) {
        text = await readFile(stagedPath,'utf8')
        await rm(join(source,'.alaira'),{recursive:true})
      }
      const resolved = await store.resolveByDigest(archived.digest)
      assert.equal(resolved.digest,archived.digest)
      return { ms, profile:archived.digest, patch:digest(text) }
    }
    const samples = []
    for (let i=0;i<7;i++) {
      let before,after
      if (i % 2) { after = await measure(true,i); before = await measure(false,i) }
      else { before = await measure(false,i); after = await measure(true,i) }
      assert.equal(after.profile,before.profile)
      assert.equal(after.patch,before.patch)
      samples.push({ before:before.ms, after:after.ms, patchSha256:after.patch })
    }
    const beforeMs = median(samples.slice(1).map(x=>x.before)), afterMs = median(samples.slice(1).map(x=>x.after))
    rows.push({ count, beforeMs, afterMs, speedup:beforeMs/afterMs, samples })
  }
  console.log(JSON.stringify({ node:process.versions.node, realModelRuns:0, measured:'candidate archive and prepared overlay only; fresh archive per sample; first pair is warmup', rows },null,2))
} finally { await rm(tmp,{recursive:true,force:true}) }
