/** Native Git is explicitly selected; these checks never use the user's repository or execute candidate code. */
import { mkdtemp,rm,access } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, vi } from '../harness.ts'
import { GitSnapshotter } from '../../src/tasks/git-snapshot.ts'
import { DEFAULT_LIMITS } from '../../src/tasks/manifest.ts'

const executable=process.env.ALAIRA_EVAL_GIT,native=it.skipIf(!executable)
const signal=()=>new AbortController().signal
const initial={ 'src/greeting.txt':'Hello\n' },outputs={ 'src/greeting.txt':'Hello, Alaira!\n' }

native('captures actual Git changes while ignoring inherited repository/config routing',async()=>{
  const prefix=join(tmpdir(),'alaira-git-poison-'),root=await mkdtemp(prefix),foreign=join(root,'foreign-git')
  vi.stubEnv('GIT_DIR',foreign)
  vi.stubEnv('GIT_CONFIG_COUNT','1')
  vi.stubEnv('GIT_CONFIG_KEY_0','diff.external')
  vi.stubEnv('GIT_CONFIG_VALUE_0','nonexistent-alaira-poison-program')
  try{
    const git=new GitSnapshotter(executable!)
    expect(await git.available(signal())).toBe(true)
    const result=await git.capture(initial,outputs,DEFAULT_LIMITS,signal())
    expect(result.status).toBe(' M src/greeting.txt\n')
    expect(result.diff).toContain('diff --git a/src/greeting.txt b/src/greeting.txt\n')
    expect(result.diff).toContain('+Hello, Alaira!\n')
    await expect(access(foreign)).rejects.toThrow()
  }finally{
    vi.unstubAllEnvs()
    if(!root.startsWith(prefix))throw new Error('Unexpected Git poison fixture path')
    await rm(root,{ recursive:true,force:true })
  }
},30000)

native('includes untracked outputs in status and enforces the complete snapshot byte limit',async()=>{
  const git=new GitSnapshotter(executable!)
  const result=await git.capture(initial,{ ...outputs,'unexpected.txt':'extra' },DEFAULT_LIMITS,signal())
  expect(result.status).toContain('?? unexpected.txt\n')
  expect(result.diff).toContain('diff --git a/unexpected.txt b/unexpected.txt\n')
  expect(result.diff).toContain('+extra\n')
  await expect(git.capture(initial,outputs,{ maxArtifactBytes:64,maxFileBytes:32,maxFiles:2 },signal())).rejects.toThrow('exceeds')
},30000)

it.each(['../escape','.git/config','.gitattributes','folder/.gitignore','GIT~1/config','file:stream','NUL.txt','CON','name.'])(
  'rejects Git/control/platform escape path %s before Git dispatch',async(path)=>{
    const missing=join(tmpdir(),'missing-alaira-git-executable')
    await expect(new GitSnapshotter(missing).capture(initial,{ [path]:'candidate' },DEFAULT_LIMITS,signal())).rejects.toThrow()
  },
)

it('rejects case aliases and relative executables without opening a repository',async()=>{
  expect(()=>new GitSnapshotter('git')).toThrow('absolute')
  const missing=join(tmpdir(),'missing-alaira-git-executable')
  await expect(new GitSnapshotter(missing).capture(initial,{ 'src/GREETING.txt':'candidate' },DEFAULT_LIMITS,signal())).rejects.toThrow('case-alias')
})

it('reports a missing binary as unavailable and propagates prior cancellation',async()=>{
  const git=new GitSnapshotter(join(tmpdir(),'missing-alaira-git-executable'))
  expect(await git.available(signal())).toBe(false)
  const controller=new AbortController();controller.abort()
  await expect(git.available(controller.signal)).rejects.toThrow()
})
