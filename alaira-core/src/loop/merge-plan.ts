/** Merge inputs and the single-candidate fallback choice. Pure (ADR-D5). */

export interface MergePatch {
  readonly relativePath: string
  readonly content: string
}

export interface MergeCandidateContribution {
  readonly candidateId: string
  readonly patches: readonly MergePatch[]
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
