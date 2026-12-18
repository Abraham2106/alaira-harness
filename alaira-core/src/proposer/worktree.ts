/** Ephemeral candidate git worktrees under .runtime/candidates with Σ-only write confinement. */
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, mkdir, open, readFile, realpath, rename, rm, unlink } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import {
  assertRelativePosixPrefix, isForbiddenHarnessTouch, pathWithinSurface,
  type HarnessProfile,
} from '../profile/index.ts'

const execGit = promisify(execFile)

function gitExecutable(): string {
  const explicit = process.env.ALAIRA_GIT_EXECUTABLE
  if (typeof explicit === 'string' && explicit.length > 0) return explicit
  if (process.platform === 'win32') {
    const bundled = 'C:\\Program Files\\Git\\cmd\\git.exe'
    if (existsSync(bundled)) return bundled
  }
  return 'git'
}

export class CandidateWorktreeError extends Error {
  readonly code: 'GIT_FAILED' | 'DIRTY_OUTSIDE_SIGMA' | 'WRITE_OUTSIDE_WORKTREE' | 'INVALID_PATH'
  constructor(code: CandidateWorktreeError['code'], message: string) {
    super(message)
    this.name = 'CandidateWorktreeError'
    this.code = code
  }
}

export interface CandidateWorktreeHandle {
  readonly gitRoot: string
  readonly worktreePath: string
  readonly branchName: string
  finish(): Promise<void>
  cancel(): Promise<void>
}

function candidateBranch(roundId: string, index: number): string {
  const safeRound = roundId.replace(/[^a-zA-Z0-9._-]/g, '_')
  return `alaira-candidate/${safeRound}-${index}`
}

function candidateRelativeDir(roundId: string, index: number): string {
  const safeRound = roundId.replace(/[^a-zA-Z0-9._-]/g, '_')
  return path.posix.join('.runtime', 'candidates', `${safeRound}-${index}`)
}

const nullFile = process.platform === 'win32' ? 'NUL' : '/dev/null'
const hasCode = (error: unknown, code: string): boolean => error instanceof Error && 'code' in error && error.code === code

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR,
    TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR,
    LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: nullFile, GIT_CONFIG_SYSTEM: nullFile,
    GIT_ATTR_NOSYSTEM: '1', GIT_CONFIG_COUNT: '0', GIT_TERMINAL_PROMPT: '0',
  }
  const defaults = ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'commit.gpgSign=false',
    '-c', `core.hooksPath=${nullFile}`, '-c', `core.attributesFile=${nullFile}`, '-c', `core.excludesFile=${nullFile}`]
  try {
    const { stdout } = await execGit(gitExecutable(), [...defaults, ...args], { cwd, env, maxBuffer: 4 * 1024 * 1024, encoding: 'buffer' })
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(stdout)
  } catch (error) {
    throw new CandidateWorktreeError('GIT_FAILED', error instanceof Error ? error.message : String(error))
  }
}

async function ownedDirectory(parent: string, name: string): Promise<string> {
  const directory = path.join(parent, name)
  try { await mkdir(directory, { mode: 0o700 }) }
  catch (error) { if (!hasCode(error,'EEXIST')) throw error }
  const info = await lstat(directory)
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new CandidateWorktreeError('WRITE_OUTSIDE_WORKTREE', 'Candidate path requires owned regular directories')
  }
  return directory
}

async function ownedGitRoot(requested: string): Promise<string> {
  if (!path.isAbsolute(requested)) throw new CandidateWorktreeError('GIT_FAILED', 'Expected an absolute candidate repository')
  const root = await realpath(requested)
  const metadata = await lstat(path.join(root,'.git'))
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
    throw new CandidateWorktreeError('GIT_FAILED', 'Expected owned Git metadata')
  }
  const top = (await git(root,['rev-parse','--show-toplevel'])).replace(/\r?\n$/, '')
  if (path.relative(root,await realpath(top)) !== '') {
    throw new CandidateWorktreeError('GIT_FAILED', 'Candidate repository resolved elsewhere')
  }
  return root
}

async function replaceOwnedFile(root: string, relative: string, body: string): Promise<void> {
  const components = relative.split('/')
  const leaf = components.pop()!
  let parent = root
  for (const name of components) parent = await ownedDirectory(parent,name)
  const target = path.join(parent,leaf)
  let mode = 0o600
  try {
    const info = await lstat(target)
    if (!info.isFile() || info.isSymbolicLink()) {
      throw new CandidateWorktreeError('WRITE_OUTSIDE_WORKTREE', 'Candidate may only replace regular files')
    }
    mode = info.mode & 0o777
  } catch (error) { if (!hasCode(error,'ENOENT')) throw error }
  const temporary = path.join(parent,`.alaira-write-${randomUUID()}.pending`)
  const file = await open(temporary,'wx',mode)
  try {
    try {
      await file.writeFile(body,'utf8')
      if (process.platform !== 'win32') await file.chmod(mode)
    } finally { await file.close() }
    await rename(temporary,target)
  } finally { await rm(temporary,{force:true}) }
}

function pathAdmitted(profile: HarnessProfile, relativePath: string): boolean {
  if (/[\u0000-\u001f\u007f]/.test(relativePath) || isForbiddenHarnessTouch(relativePath)) return false
  try {
    assertRelativePosixPrefix(relativePath, 'path')
  }
  catch {
    return false
  }
  return profile.surfaces.some(surface => pathWithinSurface(relativePath, surface))
}

function records(output: string): string[] {
  if (output === '') return []
  if (!output.endsWith('\0')) throw new CandidateWorktreeError('GIT_FAILED', 'Incomplete Git path record')
  const rows = output.slice(0,-1).split('\0')
  if (rows.includes('')) throw new CandidateWorktreeError('GIT_FAILED', 'Ambiguous Git path record')
  return rows
}

/** Inspect the exact unstaged/staged paths, not quoted line-oriented Git presentation. */
export async function assertWorktreeSigmaClean(worktreePath: string, profile: HarnessProfile): Promise<readonly string[]> {
  const output = await git(worktreePath,['status','--porcelain=v1','-z','--no-renames','--untracked-files=all'])
  const dirty = records(output).map(row => {
    if (row.length < 4 || row[2] !== ' ' || !/^[ MTADU?!]{2}$/.test(row.slice(0,2))) {
      throw new CandidateWorktreeError('GIT_FAILED', 'Unsupported Git status record')
    }
    return row.slice(3)
  })
  const outside: string[] = []
  for (const relative of dirty) {
    if (!pathAdmitted(profile, relative)) outside.push(relative)
  }
  if (outside.length > 0) {
    throw new CandidateWorktreeError(
      'DIRTY_OUTSIDE_SIGMA',
      `Worktree has changes outside editable surfaces: ${outside.join(', ')}`,
    )
  }
  return dirty
}

/** Write a userland file relative to the worktree root; refuses paths outside the tree. */
export async function writeUserlandFile(
  worktreePath: string,
  relativePath: string,
  body: string,
  profile: HarnessProfile,
): Promise<void> {
  const normalized = relativePath.replaceAll('\\', '/')
  if (!pathAdmitted(profile, normalized)) {
    throw new CandidateWorktreeError('INVALID_PATH', `Path outside editable surfaces: ${normalized}`)
  }
  await replaceOwnedFile(await realpath(worktreePath),normalized,body)
}

/**
 * Remove one userland file relative to the worktree root. Only a regular file is removed: a symlink (to a file or a
 * directory) or any other entry is refused, and so is a symlinked parent. Returns false when the file is already absent.
 */
export async function removeUserlandFile(
  worktreePath: string,
  relativePath: string,
  profile: HarnessProfile,
): Promise<boolean> {
  const normalized = relativePath.replaceAll('\\', '/')
  if (!pathAdmitted(profile, normalized)) {
    throw new CandidateWorktreeError('INVALID_PATH', `Path outside editable surfaces: ${normalized}`)
  }
  const components = normalized.split('/')
  const leaf = components.pop()!
  let parent = await realpath(worktreePath)
  // Parents are owned directories, created when missing: admission resolves the declared path inside the worktree.
  for (const name of components) parent = await ownedDirectory(parent, name)
  const target = path.join(parent, leaf)
  let info
  try { info = await lstat(target) } catch (error) {
    if (hasCode(error, 'ENOENT')) return false
    throw error
  }
  if (!info.isFile() || info.isSymbolicLink()) {
    throw new CandidateWorktreeError('WRITE_OUTSIDE_WORKTREE', 'Candidate may only remove regular files')
  }
  await unlink(target)
  return true
}

export interface WorktreeChangedFile {
  readonly relativePath: string
  readonly diffBytes: number
}

/**
 * Exact staged paths. The legacy diffBytes field still carries the textual line count here; the archive
 * evaluation also checks actual UTF-8 patch bytes before dispatch.
 */
export async function extractWorktreeDelta(worktreePath: string): Promise<readonly WorktreeChangedFile[]> {
  await git(worktreePath,['add','-A'])
  const output = await git(worktreePath,['diff','--cached','--numstat','-z','--no-renames','--no-ext-diff','--no-textconv','HEAD'])
  return records(output).map(row => {
    const a = row.indexOf('\t'), b = row.indexOf('\t', a+1)
    if (a < 1 || b <= a+1 || b >= row.length-1) throw new CandidateWorktreeError('GIT_FAILED', 'Malformed Git text diff record')
    const added = row.slice(0,a), deleted = row.slice(a+1,b), relativePath = row.slice(b+1)
    if (!/^\d+$/.test(added) || !/^\d+$/.test(deleted)) {
      throw new CandidateWorktreeError('GIT_FAILED', 'Unmeasurable candidate text diff')
    }
    const diffBytes = Number(added)+Number(deleted)
    if (!Number.isSafeInteger(diffBytes)) throw new CandidateWorktreeError('GIT_FAILED', 'Candidate diff too large')
    if (/[\u0000-\u001f\u007f]/.test(relativePath)) throw new CandidateWorktreeError('INVALID_PATH', 'Candidate path has a control character')
    assertRelativePosixPrefix(relativePath,'candidate diff path')
    return {relativePath,diffBytes}
  })
}

export interface CreateCandidateWorktreeOptions {
  readonly gitRoot: string
  readonly roundId: string
  readonly candidateIndex: number
  readonly profile: HarnessProfile
}

/**
 * Materialize `.runtime/candidates/<roundId>-<j>` as a linked worktree on a fresh branch.
 * Caller supplies an isolated gitRoot (tmpdir); never the interactive sessions tree.
 */
export async function createCandidateWorktree(
  options: CreateCandidateWorktreeOptions,
): Promise<CandidateWorktreeHandle> {
  const { roundId, candidateIndex, profile } = options
  const gitRoot = await ownedGitRoot(options.gitRoot)
  const dirs = candidateRelativeDir(roundId,candidateIndex).split('/')
  const leaf = dirs.pop()!
  let parent = gitRoot
  for(const dir of dirs) parent = await ownedDirectory(parent,dir)
  const worktreePath = path.join(parent,leaf)
  const branchName = candidateBranch(roundId,candidateIndex)
  await git(gitRoot, ['worktree', 'add', '-b', branchName, worktreePath, 'HEAD'])
  let removed = false
  const cleanup = async (): Promise<void> => {
    if (removed) return
    removed = true
    try {
      await git(gitRoot, ['worktree', 'remove', '--force', worktreePath])
    }
    catch {
      await rm(worktreePath, { recursive: true, force: true })
    }
    try {
      await git(gitRoot, ['branch', '-D', branchName])
    }
    catch (_branchCleanupError) {
      /* branch may already be gone */
    }
  }
  return {
    gitRoot,
    worktreePath,
    branchName,
    async finish() {
      await assertWorktreeSigmaClean(worktreePath, profile)
      await cleanup()
    },
    async cancel() {
      await cleanup()
    },
  }
}

/** Bootstrap a disposable git repo with baseline userland for isolated proposer tests. */
export async function initFixtureGitRepo(root: string, seedPaths: Readonly<Record<string, string>>): Promise<void> {
  const seed = Object.entries(seedPaths)
  for (const [relative] of seed) {
    assertRelativePosixPrefix(relative,'seed path')
    if (relative.split('/').some(part => /^\.git$/i.test(part))) {
      throw new CandidateWorktreeError('INVALID_PATH','Seed may not contain Git metadata')
    }
  }
  const owned = await realpath(root)
  await git(owned,['init','--template='])
  await git(owned,['config','user.email','proposer@test.local'])
  await git(owned,['config','user.name','Alaira Proposer Fixture'])
  for (const [relative, body] of seed) await replaceOwnedFile(owned,relative,body)
  await git(root, ['add', '-A'])
  await git(root, ['commit', '-m', 'fixture baseline'])
  const head = await readFile(path.join(root, '.git', 'HEAD'), 'utf8')
  if (!head.includes('ref:')) {
    throw new CandidateWorktreeError('GIT_FAILED', 'fixture repo missing branch HEAD')
  }
}
