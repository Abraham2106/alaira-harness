/** Merge multiple accepted candidates into h′ inside a clean Σ-confined worktree. */
import type { SurfaceManifest } from '../profile/index.ts';
import { admitCandidateDiff } from '../profile/index.ts';
import { type ProfilePatch } from '../proposer/contracts.ts';
import { selectBestSingleCandidate, type MergeCandidateContribution, type MergePatch } from './merge-plan.ts';
export { selectBestSingleCandidate, type MergeCandidateContribution, type MergePatch };
export interface MergeBuildResult {
    readonly mergeId: string;
    readonly worktreePath: string;
    readonly diffDigest: string;
    readonly delta: readonly {
        readonly relativePath: string;
        readonly diffBytes: number;
    }[];
    readonly admission: Awaited<ReturnType<typeof admitCandidateDiff>>;
    /** Present only when the host requests a live, owned worktree. */
    readonly cleanup?: () => Promise<void>;
}
/**
 * Build {@link h_prime} by layering accepted candidate patches in declaration order.
 * Later candidates overwrite the same relative path deterministically.
 */
export declare function mergeAcceptedCandidates(manifest: SurfaceManifest, gitRoot: string, roundId: string, accepted: readonly MergeCandidateContribution[], options?: {
    readonly retainWorktree?: true;
}): Promise<MergeBuildResult>;
/** Materialize the immutable plan already fixed by the campaign, and optionally transfer its worktree. */
export declare function materializeMergedPatches(manifest: SurfaceManifest, gitRoot: string, roundId: string, patches: readonly ProfilePatch[], retain: boolean): Promise<MergeBuildResult>;
