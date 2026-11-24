import path from 'node:path'
import { lstat, realpath } from 'node:fs/promises'
import { admitCandidateDiffWith } from './admit.ts'
import type { CandidateChangedFile, CandidateDiffDecision, SurfaceManifest } from './types.ts'

function insideRoot(resolved: string, rootReal: string): boolean {
  if (resolved === rootReal) return true
  const prefix = rootReal.endsWith(path.sep) ? rootReal : `${rootReal}${path.sep}`
  return resolved.startsWith(prefix)
}

/**
 * Resolve a relative posix path under worktreeRoot without following escape symlinks/junctions.
 * @returns Resolved absolute path when contained; otherwise an error message.
 */
export async function resolveContainedPath(worktreeRoot: string, relativePosix: string): Promise<string | { error: string }> {
  let rootStat
  try {
    rootStat = await lstat(worktreeRoot)
  }
  catch {
    return { error: 'worktree root is missing' }
  }
  if (rootStat.isSymbolicLink()) return { error: 'worktree root is a symlink' }
  let rootReal: string
  try {
    rootReal = await realpath(worktreeRoot)
  }
  catch {
    return { error: 'worktree root is not resolvable' }
  }

  const segments = relativePosix.split('/')
  let current = rootReal
  for (const [index, segment] of segments.entries()) {
    current = path.join(current, segment)
    let stat
    try {
      stat = await lstat(current)
    }
    catch {
      if (index < segments.length - 1) return { error: `missing path segment for ${relativePosix}` }
      break
    }
    if (stat.isSymbolicLink()) return { error: `symlink in path: ${relativePosix}` }
    let resolved: string
    try {
      resolved = await realpath(current)
    }
    catch {
      return { error: `path not resolvable: ${relativePosix}` }
    }
    if (!insideRoot(resolved, rootReal)) return { error: `path escapes worktree: ${relativePosix}` }
    current = resolved
  }
  return current
}

/**
 * Admite δ solo cuando touches(δ) ⊆ Σ, |δ| ≤ B y cada ruta queda confinada al worktree sin symlinks.
 * @param manifest Surface manifest with Σ, B y digest canónico.
 * @param worktreeRoot Absolute path to the ephemeral candidate worktree.
 * @param changedFiles Relative paths and per-file diff byte counts.
 */
export function admitCandidateDiff(
  manifest: SurfaceManifest,
  worktreeRoot: string,
  changedFiles: readonly CandidateChangedFile[],
): Promise<CandidateDiffDecision> {
  return admitCandidateDiffWith(manifest, changedFiles, relativePath => resolveContainedPath(worktreeRoot, relativePath))
}
