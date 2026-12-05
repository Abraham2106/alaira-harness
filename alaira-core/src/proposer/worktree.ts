/** Ephemeral candidate git worktrees under .runtime/candidates with Σ-only write confinement. */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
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

async function git(cwd: string, args: readonly string[]): Promise<string> {
  try {
    const { stdout } = await execGit(gitExecutable(), args, { cwd, maxBuffer: 4 * 1024 * 1024 })
    return stdout.trim()
  }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new CandidateWorktreeError('GIT_FAILED', message)
  }
}

function pathAdmitted(profile: HarnessProfile, relativePath: string): boolean {
  if (isForbiddenHarnessTouch(relativePath)) return false
  try {
    assertRelativePosixPrefix(relativePath, 'path')
  }
  catch {
    return false
  }
  return profile.surfaces.some(surface => pathWithinSurface(relativePath, surface))
}

function parsePorcelain(pathsOutput: string): string[] {
  const relative: string[] = []
  for (const line of pathsOutput.split('\n')) {
    if (!line.trim()) continue
    const status = line.slice(0, 2)
    if (status === '??' || status.includes('M') || status.includes('A') || status.includes('D') || status.includes('R')) {
      const filePath = line.slice(2).trim().replace(/\\/g, '/')
      if (!filePath) continue
      const renamed = filePath.includes(' -> ')
      const start = renamed ? filePath.lastIndexOf(' -> ') + 4 : 0
      const tab = filePath.indexOf('\t')
      relative.push(filePath.slice(start, !renamed && tab >= 0 ? tab : undefined))
    }
  }
  return relative
}

/** List dirty paths in the worktree; fail when any touch lies outside declared Σ. */
export async function assertWorktreeSigmaClean(
  worktreePath: string,
  profile: HarnessProfile,
): Promise<readonly string[]> {
  const output = await git(worktreePath, ['status', '--porcelain'])
  const dirty = parsePorcelain(output)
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
  const target = path.resolve(worktreePath, ...normalized.split('/'))
  const rootReal = path.resolve(worktreePath)
  if (!target.startsWith(rootReal + path.sep) && target !== rootReal) {
    throw new CandidateWorktreeError('WRITE_OUTSIDE_WORKTREE', `Resolved path escapes worktree: ${normalized}`)
  }
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, body, 'utf8')
}

export interface WorktreeChangedFile {
  readonly relativePath: string
  readonly diffBytes: number
}

/** Diff stat against HEAD for admission and gate R4. */
export async function extractWorktreeDelta(worktreePath: string): Promise<readonly WorktreeChangedFile[]> {
  await git(worktreePath, ['add', '-A'])
  const numstat = await git(worktreePath, ['diff', '--cached', '--numstat', 'HEAD'])
  const changed: WorktreeChangedFile[] = []
  for (const line of numstat.split('\n')) {
    if (!line.trim()) continue
    const [added, removed, filePath] = line.split('\t')
    if (!filePath) continue
    const relative = filePath.replaceAll('\\', '/')
    const addN = Number(added)
    const remN = Number(removed)
    const diffBytes = (Number.isFinite(addN) ? addN : 0) + (Number.isFinite(remN) ? remN : 0)
    changed.push({ relativePath: relative, diffBytes })
  }
  return changed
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
  const { gitRoot, roundId, candidateIndex, profile } = options
  const relDir = candidateRelativeDir(roundId, candidateIndex)
  const worktreePath = path.join(gitRoot, ...relDir.split('/'))
  const branchName = candidateBranch(roundId, candidateIndex)
  await mkdir(path.dirname(worktreePath), { recursive: true })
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
  await git(root, ['init'])
  await git(root, ['config', 'user.email', 'proposer@test.local'])
  await git(root, ['config', 'user.name', 'Alaira Proposer Fixture'])
  for (const [relative, body] of Object.entries(seedPaths)) {
    const target = path.join(root, ...relative.split('/'))
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, body, 'utf8')
  }
  await git(root, ['add', '-A'])
  await git(root, ['commit', '-m', 'fixture baseline'])
  const head = await readFile(path.join(root, '.git', 'HEAD'), 'utf8')
  if (!head.includes('ref:')) {
    throw new CandidateWorktreeError('GIT_FAILED', 'fixture repo missing branch HEAD')
  }
}
