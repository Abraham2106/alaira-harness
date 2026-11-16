import { assertRelativePosixPrefix, pathWithinSurface } from './posix-path.ts'
import { enforceDiffBudget } from './budget.ts'
import { resolveContainedPath } from './worktree.ts'
import type {
  CandidateChangedFile,
  CandidateDiffDecision,
  HarnessEditDecision,
  HarnessProfile,
  SurfaceManifest,
} from './types.ts'

/** Paths never admissible even if mistakenly listed in Σ. */
export const FORBIDDEN_TOUCH_PREFIXES = ['kernel/', 'partitions/'] as const

export function isForbiddenHarnessTouch(relativePath: string): boolean {
  for (const prefix of FORBIDDEN_TOUCH_PREFIXES) {
    if (relativePath === prefix.slice(0, -1) || relativePath.startsWith(prefix)) return true
  }
  return false
}

function pathAdmitted(profile: HarnessProfile, path: string): boolean {
  if (isForbiddenHarnessTouch(path)) return false
  try {
    assertRelativePosixPrefix(path, 'path')
  }
  catch {
    return false
  }
  return profile.surfaces.some(surface => pathWithinSurface(path, surface))
}

/** Allow edits only under declared surfaces; deny on the first out-of-surface path.
 * @param profile Loaded harness profile version 1.
 * @param paths Relative posix paths the agent proposes to edit.
 */
export function admitHarnessEdit(profile: HarnessProfile, paths: readonly string[]): HarnessEditDecision {
  for (const path of paths) {
    if (!pathAdmitted(profile, path)) return { decision: 'deny', path }
  }
  return { decision: 'allow' }
}

/**
 * Admite δ solo cuando touches(δ) ⊆ Σ, |δ| ≤ B y cada ruta queda confinada al worktree sin symlinks.
 * @param manifest Surface manifest with Σ, B y digest canónico.
 * @param worktreeRoot Absolute path to the ephemeral candidate worktree.
 * @param changedFiles Relative paths and per-file diff byte counts.
 */
export async function admitCandidateDiff(
  manifest: SurfaceManifest,
  worktreeRoot: string,
  changedFiles: readonly CandidateChangedFile[],
): Promise<CandidateDiffDecision> {
  const seen = new Set<string>()
  for (const file of changedFiles) {
    const relativePath = file.relativePath.replaceAll('\\', '/')
    try {
      assertRelativePosixPrefix(relativePath, 'changedFiles.relativePath')
    }
    catch {
      return { decision: 'deny', reason: 'invalid relative path', path: relativePath }
    }
    if (seen.has(relativePath)) return { decision: 'deny', reason: 'duplicate path in diff', path: relativePath }
    seen.add(relativePath)
    if (isForbiddenHarnessTouch(relativePath)) {
      return { decision: 'deny', reason: 'forbidden kernel or partition path', path: relativePath }
    }
    if (!pathAdmitted(manifest, relativePath)) {
      return { decision: 'deny', reason: 'path outside declared surfaces', path: relativePath }
    }
    const resolved = await resolveContainedPath(worktreeRoot, relativePath)
    if (typeof resolved !== 'string') {
      return { decision: 'deny', reason: resolved.error, path: relativePath }
    }
    if (file.diffBytes < 0 || !Number.isFinite(file.diffBytes)) {
      return { decision: 'deny', reason: 'invalid diff byte count', path: relativePath }
    }
  }
  const budgetReason = enforceDiffBudget(manifest, changedFiles)
  if (budgetReason) return { decision: 'deny', reason: budgetReason }
  return { decision: 'allow' }
}
