/** Merge inputs and the single-candidate fallback choice. Pure (ADR-D5). */
import { createHash } from 'node:crypto'

export interface MergePatch {
  readonly relativePath: string
  readonly content: string
}

export interface MergeCandidateContribution {
  readonly candidateId: string
  readonly patches: readonly MergePatch[]
}

/** Hash patch paths and contents in path order, excluding proposal metadata. */
export function digestPatches(patches: readonly MergePatch[]): string {
  const canonical = patches
    .map(patch => ({ relativePath: patch.relativePath, content: patch.content }))
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath))
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex')
}

/** Own the exact strings used at preflight, evaluation and commit boundaries. */
export function freezeMergePatches(patches: readonly MergePatch[]): readonly MergePatch[] {
  return Object.freeze(patches.map(({ relativePath, content }) => Object.freeze({ relativePath, content })))
}

/** Apply accepted contributions in declaration order; later patches win on an identical path. */
export function canonicalMergedPatches(contributions: readonly MergeCandidateContribution[]): readonly MergePatch[] {
  const byPath = new Map<string, string>()
  for (const { patches } of contributions) {
    for (const { relativePath, content } of patches) byPath.set(relativePath, content)
  }
  return freezeMergePatches([...byPath]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([relativePath, content]) => ({ relativePath, content })))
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
