/** Git confinement tested entirely inside owned fixture paths. */
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from '../harness.ts'
import { mapDeclaredPatchBytes } from '../../src/proposer/contracts.ts'
import { loadHarnessProfile } from '../../src/profile/index.ts'
import { assertWorktreeSigmaClean, createCandidateWorktree, extractWorktreeDelta, initFixtureGitRepo, writeUserlandFile } from '../../src/proposer/worktree.ts'

async function fixture(){
  const root=await mkdtemp(join(tmpdir(),'alaira-worktree-fixture-'))
  onTestFinished(()=>rm(root,{recursive:true,force:true}))
  const profile=loadHarnessProfile(JSON.parse(await readFile(fileURLToPath(new URL('../fixtures/launcher/harness-profile.json',import.meta.url)),'utf8')))
  return {root,profile}
}

it('uses an owned Git root and preserves exact unstaged and staged paths',async()=>{
  const {root,profile}=await fixture()
  const owner=join(root,'owner'), other=join(root,'other'), file='userland/prompts/quoted name.txt'
  await mkdir(owner);await mkdir(other)
  await initFixtureGitRepo(other,{'sentinel.txt':'unrelated fixture'})
  const previous=process.env.GIT_DIR
  process.env.GIT_DIR=join(other,'.git')
  try{
    await initFixtureGitRepo(owner,{[file]:'original\n'})
    const handle=await createCandidateWorktree({gitRoot:owner,roundId:'fixture-round',candidateIndex:1,profile})
    try{
      await writeUserlandFile(handle.worktreePath,file,'candidate\n',profile)
      expect(await assertWorktreeSigmaClean(handle.worktreePath,profile)).toEqual([file])
      expect(await extractWorktreeDelta(handle.worktreePath)).toEqual([{relativePath:file,diffBytes:2}])
      expect(await readFile(join(owner,file),'utf8')).toBe('original\n')
      expect(await readFile(join(other,'sentinel.txt'),'utf8')).toBe('unrelated fixture')
    }finally{await handle.cancel()}
  }finally{
    if(previous===undefined)delete process.env.GIT_DIR
    else process.env.GIT_DIR=previous
  }
})

const posix=process.platform==='win32'?it.skip:it
posix('refuses an aliased directory and preserves the sibling fixture',async()=>{
  const {root,profile}=await fixture()
  const work=join(root,'workspace'), sibling=join(root,'sibling')
  await mkdir(join(work,'userland'),{recursive:true})
  await mkdir(sibling)
  await writeFile(join(sibling,'format.txt'),'unchanged')
  await symlink(sibling,join(work,'userland','prompts'))
  await expect(writeUserlandFile(work,'userland/prompts/format.txt','candidate',profile)).rejects.toThrow('owned regular directories')
  expect(await readFile(join(sibling,'format.txt'),'utf8')).toBe('unchanged')
})

it('validates declared bytes independently of observed line statistics', () => {
  const relativePath='userland/prompts/format.txt'
  const observed=[{relativePath,diffBytes:2}]
  expect(mapDeclaredPatchBytes(observed,[{relativePath,content:'áéí'}])).toEqual([{relativePath,diffBytes:6}])
  expect(()=>mapDeclaredPatchBytes(observed,[])).toThrow('not part of the declared patch')
})
