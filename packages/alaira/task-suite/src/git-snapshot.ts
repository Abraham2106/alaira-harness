/** Trusted Git captures data in an owned throwaway repository; candidate code is never executed. */
import { execFile } from 'node:child_process'
import { mkdtemp,mkdir,writeFile,rm } from 'node:fs/promises'
import { dirname,isAbsolute,join,resolve,sep } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { normalizeArtifact } from './artifact.ts'
import { normalizeTaskPath } from './path.ts'
import type { CandidateGitArtifact,TaskLimits } from './types.ts'

const execute=promisify(execFile)

/** Host-selected Git executable, with no caller-selected commands, environment, remotes or templates. */
export class GitSnapshotter {
  /** Host-selected executable included in evaluator identity. */
  get executionIdentity(): string { return this.executable }
  constructor(private readonly executable:string){
    if(!isAbsolute(executable))throw new Error('Git snapshot requires an absolute executable')
  }

  /** Probe the explicitly selected binary without installing or authenticating anything. */
  async available(signal:AbortSignal):Promise<boolean>{
    try{return (await this.command(['--version'],undefined,signal)).startsWith('git version ')}catch{signal.throwIfAborted();return false}
  }

  /** Capture a real status/diff against immutable fixture data using fixed local Git operations.
   * @param fixtures Host-selected input files; control files and unsafe portable paths are refused.
   * @param outputs Only files written through the evaluation tool, never a model-authored status/diff.
   * @param limits Bounds apply to both input/output maps and the complete captured artifact.
   * @param signal Cancellation propagates to commands; cleanup is awaited before returning or rejecting.
   * @returns Native porcelain status and diff. No commit, file or configuration touches the user's repository.
   * @throws On unavailable Git, invalid data, command/output limits or failed cleanup; no snapshot is fabricated.
   */
  async capture(
    fixtures:Readonly<Record<string,string>>,outputs:Readonly<Record<string,string>>,limits:TaskLimits,signal:AbortSignal,
  ):Promise<CandidateGitArtifact>{
    normalizeArtifact({ files:fixtures },limits);normalizeArtifact({ files:outputs },limits)
    const entries=(files:Readonly<Record<string,string>>)=>Object.entries(files).map(([path,text])=>[this.path(path),text] as const)
    const initial=entries(fixtures),changes=entries(outputs)
    const names=new Map<string,string>()
    for(const [path] of [...initial,...changes]){
      const previous=names.get(path.toLowerCase())
      if(previous!==undefined&&previous!==path)throw new Error('Git fixture has a case-alias collision')
      names.set(path.toLowerCase(),path)
    }
    const prefix=resolve(tmpdir(),'alaira-git-evaluation-'),home=await mkdtemp(prefix),repo=join(home,'repo')
    try{
      await mkdir(repo);await mkdir(join(home,'empty-template'));await writeFile(join(home,'empty-config'),'')
      const git=(args:string[])=>this.command(args,home,signal)
      await git(['init','--quiet','--object-format=sha1','--initial-branch=fixture','--template='+join(home,'empty-template'),repo])
      const materialize=async(files:readonly(readonly[string,string])[])=>{
        for(const [path,text] of files){
          signal.throwIfAborted()
          const target=resolve(repo,path)
          if(!target.startsWith(repo+sep))throw new Error('Git fixture path escaped its workspace')
          await mkdir(dirname(target),{ recursive:true });await writeFile(target,text,{ encoding:'utf8',mode:0o600 })
        }
      }
      await materialize(initial)
      await git(['add','--all','--','.'])
      const tree=(await git(['write-tree'])).trim()
      if(!/^[a-f0-9]{40}$/.test(tree))throw new Error('Invalid fixture tree identity')
      const commit=(await git(['commit-tree',tree,'-m','Evaluation fixture'])).trim()
      if(!/^[a-f0-9]{40}$/.test(commit))throw new Error('Invalid fixture commit identity')
      await git(['update-ref','HEAD',commit])
      await materialize(changes)
      const status=await git(['status','--porcelain=v1','--untracked-files=all','--ignore-submodules=all'])
      // Include new file bodies without changing the observed pre-staging status.
      await git(['add','--intent-to-add','--all','--','.'])
      const diff=await git(['diff','--no-ext-diff','--no-textconv','--no-renames','--no-color','--src-prefix=a/','--dst-prefix=b/','--','.'])
      const result={ status,diff }
      normalizeArtifact({ git:result },limits)
      return result
    }finally{
      if(!resolve(home).startsWith(prefix))throw new Error('Refusing cleanup outside owned Git fixture')
      await rm(home,{ recursive:true,force:true })
    }
  }

  private path(value:string):string{
    const path=normalizeTaskPath(value)
    for(const segment of path.split('/')){
      if(!/^[A-Za-z0-9._-]+$/.test(segment)||/[. ]$/.test(segment)
        ||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment)
        ||/^\.git(?:$|ignore$|attributes$|modules$|config$)/i.test(segment))throw new Error('Git fixture path is not permitted')
    }
    return path
  }

  private async command(args:string[],home:string|undefined,signal:AbortSignal):Promise<string>{
    signal.throwIfAborted()
    const empty=home?join(home,'empty-config'):process.platform==='win32'?'NUL':'/dev/null'
    const env:NodeJS.ProcessEnv={ SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,
      PATH:dirname(this.executable),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:empty,GIT_CONFIG_SYSTEM:empty,
      GIT_ATTR_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0',GIT_CONFIG_COUNT:'0',LC_ALL:'C',
      GIT_AUTHOR_DATE:'2000-01-01T00:00:00Z',GIT_COMMITTER_DATE:'2000-01-01T00:00:00Z' }
    const flags=['--no-pager','-c','core.autocrlf=false','-c','core.fileMode=false','-c','core.quotePath=false',
      '-c','core.fsmonitor=false','-c','commit.gpgSign=false','-c','core.hooksPath='+empty,
      '-c','core.attributesFile='+empty,'-c','core.excludesFile='+empty,
      '-c','user.name=Alaira Fixture','-c','user.email=fixture@invalid.test']
    try{
      const result=await execute(this.executable,[...flags,...args],{ cwd:home?join(home,'repo'):undefined,
        env,signal,timeout:10000,maxBuffer:1048576,encoding:'utf8',windowsHide:true })
      return result.stdout
    }catch{signal.throwIfAborted();throw new Error('Git snapshot command failed')}
  }
}
