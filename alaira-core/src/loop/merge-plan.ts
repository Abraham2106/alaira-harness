/** Merge inputs and the single-candidate fallback choice. Pure (ADR-D5). */
import { createHash } from 'node:crypto'

export interface MergePatch {
  readonly relativePath: string
  readonly content: string
  /** Remove the file; `content` is then empty. */
  readonly delete?: true
}

export interface MergeCandidateContribution {
  readonly candidateId: string
  readonly patches: readonly MergePatch[]
}

// The deletion marker is kept only when set, so every digest and frozen patch that predates deletions is unchanged.
const canonicalPatch = ({ relativePath, content, delete: remove }: MergePatch): MergePatch =>
  remove === true ? { relativePath, content, delete: true } : { relativePath, content }

/** Hash patch paths and contents in path order, excluding proposal metadata. */
export function digestPatches(patches: readonly MergePatch[]): string {
  const canonical = patches
    .map(canonicalPatch)
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath))
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex')
}

/** Own the exact strings used at preflight, evaluation and commit boundaries. */
export function freezeMergePatches(patches: readonly MergePatch[]): readonly MergePatch[] {
  return Object.freeze(patches.map(patch => Object.freeze(canonicalPatch(patch))))
}

/** Apply accepted contributions in declaration order; later patches win on an identical path. */
export function canonicalMergedPatches(contributions: readonly MergeCandidateContribution[]): readonly MergePatch[] {
  const byPath = new Map<string, MergePatch>()
  for (const { patches } of contributions) {
    for (const patch of patches) byPath.set(patch.relativePath, patch)
  }
  return freezeMergePatches([...byPath]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, patch]) => patch))
}

/** Gamma-4 tie-break inputs; an unknown value sorts after every known one. */
export interface SelectionEfficiency {
  /** Complete candidate token cost; omit when incomplete. */
  readonly cost?: number
  /** Stored profile bytes computed by the trusted host. */
  readonly profileBytes?: number
}

const lowerFirst = (left: number | undefined, right: number | undefined): number =>
  (left ?? Number.POSITIVE_INFINITY) - (right ?? Number.POSITIVE_INFINITY) || 0

/**
 * Select the best accepted subset when merged {@link h_prime} fails gate revalidation.
 * Picks the single candidate with the highest held-out pass mean (tie-break held-in). With `breakTiesByEfficiency`
 * (gamma-4 only), equal pass rates then prefer the lower cost and then the smaller profile; the sort is stable, so
 * a full tie keeps the earliest candidate.
 */
export function selectBestSingleCandidate<T extends {
  readonly candidateId: string; readonly heldInP: number; readonly heldOutP: number
} & SelectionEfficiency>(
  accepted: readonly T[],
  options: { readonly breakTiesByEfficiency?: boolean } = {},
): T {
  const [best] = [...accepted].sort((left, right) => {
    if (right.heldOutP !== left.heldOutP) return right.heldOutP - left.heldOutP
    if (options.breakTiesByEfficiency !== true) return right.heldInP - left.heldInP
    if (right.heldInP !== left.heldInP) return right.heldInP - left.heldInP
    return lowerFirst(left.cost, right.cost) || lowerFirst(left.profileBytes, right.profileBytes)
  })
  if (best === undefined) throw new Error('merge-fallback: empty accepted set')
  return best
}
