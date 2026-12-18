export interface MergePatch {
    readonly relativePath: string;
    readonly content: string;
    /** Remove the file; `content` is then empty. */
    readonly delete?: true;
}
export interface MergeCandidateContribution {
    readonly candidateId: string;
    readonly patches: readonly MergePatch[];
}
/** Hash patch paths and contents in path order, excluding proposal metadata. */
export declare function digestPatches(patches: readonly MergePatch[]): string;
/** Own the exact strings used at preflight, evaluation and commit boundaries. */
export declare function freezeMergePatches(patches: readonly MergePatch[]): readonly MergePatch[];
/** Apply accepted contributions in declaration order; later patches win on an identical path. */
export declare function canonicalMergedPatches(contributions: readonly MergeCandidateContribution[]): readonly MergePatch[];
/** Gamma-4 tie-break inputs; an unknown value sorts after every known one. */
export interface SelectionEfficiency {
    /** Complete candidate token cost; omit when incomplete. */
    readonly cost?: number;
    /** Stored profile bytes computed by the trusted host. */
    readonly profileBytes?: number;
}
/**
 * Select the best accepted subset when merged {@link h_prime} fails gate revalidation.
 * Picks the single candidate with the highest held-out pass mean (tie-break held-in). With `breakTiesByEfficiency`
 * (gamma-4 only), equal pass rates then prefer the lower cost and then the smaller profile; the sort is stable, so
 * a full tie keeps the earliest candidate.
 */
export declare function selectBestSingleCandidate<T extends {
    readonly candidateId: string;
    readonly heldInP: number;
    readonly heldOutP: number;
} & SelectionEfficiency>(accepted: readonly T[], options?: {
    readonly breakTiesByEfficiency?: boolean;
}): T;
