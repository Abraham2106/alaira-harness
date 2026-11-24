import type { SurfaceManifest } from '../profile/index.ts';
import { admitCandidateDiff } from '../profile/index.ts';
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
}
/**
 * Build {@link h_prime} by layering accepted candidate patches in declaration order.
 * Later candidates overwrite the same relative path deterministically.
 */
export declare function mergeAcceptedCandidates(manifest: SurfaceManifest, gitRoot: string, roundId: string, accepted: readonly MergeCandidateContribution[]): Promise<MergeBuildResult>;
