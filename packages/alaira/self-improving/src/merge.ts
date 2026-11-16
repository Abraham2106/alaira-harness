/** Merge multiple accepted candidates into h′ inside a clean Σ-confined worktree. */
import { createHash } from 'node:crypto'
import type { SurfaceManifest } from '@deepseek-ai/dsh-alaira-harness-profile'
import { admitCandidateDiff } from '@deepseek-ai/dsh-alaira-harness-profile'
import {
  assertWorktreeSigmaClean,
  createCandidateWorktree,
  extractWorktreeDelta,
  writeUserlandFile,
} from '@deepseek-ai/dsh-alaira-proposer'

export interface MergePatch {
  readonly relativePath: string
  readonly content: string
}

export interface MergeCandidateContribution {
  readonly candidateId: string
  readonly patches: readonly MergePatch[]
}

export interface MergeBuildResult {
  readonly mergeId: string
  readonly worktreePath: string
  readonly diffDigest: string
  readonly delta: readonly { readonly relativePath: string; readonly diffBytes: number }[]
  readonly admission: Awaited<ReturnType<typeof admitCandidateDiff>>
}

function digestPatches(patches: readonly MergePatch[]): string {
  const canonical = patches
    .map(patch => ({ relativePath: patch.relativePath, content: patch.content }))
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath))
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex')
}

/**
 * Build {@link h_prime} by layering accepted candidate patches in declaration order.
 * Later candidates overwrite the same relative path deterministically.
 */
export async function mergeAcceptedCandidates(
  manifest: SurfaceManifest,
  gitRoot: string,
  roundId: string,
  accepted: readonly MergeCandidateContribution[],
): Promise<MergeBuildResult> {
  if (accepted.length < 2) throw new Error('merge: requires at least two accepted candidates')
  const mergedPatches = new Map<string, string>()
  for (const candidate of accepted) {
    for (const patch of candidate.patches) mergedPatches.set(patch.relativePath, patch.content)
  }
  const patches: MergePatch[] = [...mergedPatches.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([relativePath, content]) => ({ relativePath, content }))
  const mergeId = digestPatches(patches)
  const worktree = await createCandidateWorktree({
    gitRoot,
    roundId: `${roundId}-merge`,
    candidateIndex: 0,
    profile: manifest,
  })
  try {
    for (const patch of patches) {
      await writeUserlandFile(worktree.worktreePath, patch.relativePath, patch.content, manifest)
    }
    await assertWorktreeSigmaClean(worktree.worktreePath, manifest)
    const delta = await extractWorktreeDelta(worktree.worktreePath)
    const admission = await admitCandidateDiff(manifest, worktree.worktreePath, delta)
    return Object.freeze({
      mergeId,
      worktreePath: worktree.worktreePath,
      diffDigest: mergeId,
      delta,
      admission,
    })
  }
  finally {
    await worktree.cancel()
  }
}

/**
 * Select the best accepted subset when merged {@link h_prime} fails gate revalidation.
 * Picks the single candidate with the highest held-out pass mean (tie-break held-in).
 */
export function selectBestSingleCandidate<T extends { readonly candidateId: string; readonly heldInP: number; readonly heldOutP: number }>(
  accepted: readonly T[],
): T {
  const [best] = [...accepted].sort((left, right) => {
    if (right.heldOutP !== left.heldOutP) return right.heldOutP - left.heldOutP
    return right.heldInP - left.heldInP
  })
  if (best === undefined) throw new Error('merge-fallback: empty accepted set')
  return best
}
