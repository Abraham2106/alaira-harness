/** Merge multiple accepted candidates into h′ inside a clean Σ-confined worktree. */
import { createHash } from 'node:crypto'
import type { SurfaceManifest } from '../profile/index.ts'
import { admitCandidateDiff } from '../profile/index.ts'
import {
  assertWorktreeSigmaClean,
  createCandidateWorktree,
  extractWorktreeDelta,
  writeUserlandFile,
} from '../proposer/index.ts'
import { mapDeclaredPatchBytes } from '../proposer/contracts.ts'
import { canonicalMergedPatches, selectBestSingleCandidate, type MergeCandidateContribution, type MergePatch } from './merge-plan.ts'

export { selectBestSingleCandidate, type MergeCandidateContribution, type MergePatch }

export interface MergeBuildResult {
  readonly mergeId: string
  readonly worktreePath: string
  readonly diffDigest: string
  readonly delta: readonly { readonly relativePath: string; readonly diffBytes: number }[]
  readonly admission: Awaited<ReturnType<typeof admitCandidateDiff>>
  /** Present only when the host requests a live, owned worktree. */
  readonly cleanup?: () => Promise<void>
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
  options: { readonly retainWorktree?: true } = {},
): Promise<MergeBuildResult> {
  if (accepted.length < 2) throw new Error('merge: requires at least two accepted candidates')
  return materializeMergedPatches(manifest, gitRoot, roundId, canonicalMergedPatches(accepted), options.retainWorktree === true)
}

/** Materialize the immutable plan already fixed by the campaign, and optionally transfer its worktree. */
export async function materializeMergedPatches(
  manifest: SurfaceManifest, gitRoot: string, roundId: string,
  patches: readonly MergePatch[], retain: boolean,
): Promise<MergeBuildResult> {
  const mergeId = digestPatches(patches)
  const worktree = await createCandidateWorktree({
    gitRoot,
    roundId: `${roundId}-merge`,
    candidateIndex: 0,
    profile: manifest,
  })
  let transferred = false
  try {
    for (const patch of patches) {
      await writeUserlandFile(worktree.worktreePath, patch.relativePath, patch.content, manifest)
    }
    await assertWorktreeSigmaClean(worktree.worktreePath, manifest)
    const delta = mapDeclaredPatchBytes(await extractWorktreeDelta(worktree.worktreePath),patches)
    const admission = await admitCandidateDiff(manifest, worktree.worktreePath, delta)
    const result: MergeBuildResult = Object.freeze({
      mergeId,
      worktreePath: worktree.worktreePath,
      diffDigest: mergeId,
      delta,
      admission,
      ...(retain ? { cleanup: worktree.cancel } : {}),
    })
    transferred = retain
    return result
  }
  finally {
    if (!transferred) await worktree.cancel()
  }
}
