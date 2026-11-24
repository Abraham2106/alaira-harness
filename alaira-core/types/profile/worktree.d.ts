import type { CandidateChangedFile, CandidateDiffDecision, SurfaceManifest } from './types.ts';
/**
 * Resolve a relative posix path under worktreeRoot without following escape symlinks/junctions.
 * @returns Resolved absolute path when contained; otherwise an error message.
 */
export declare function resolveContainedPath(worktreeRoot: string, relativePosix: string): Promise<string | {
    error: string;
}>;
/**
 * Admite δ solo cuando touches(δ) ⊆ Σ, |δ| ≤ B y cada ruta queda confinada al worktree sin symlinks.
 * @param manifest Surface manifest with Σ, B y digest canónico.
 * @param worktreeRoot Absolute path to the ephemeral candidate worktree.
 * @param changedFiles Relative paths and per-file diff byte counts.
 */
export declare function admitCandidateDiff(manifest: SurfaceManifest, worktreeRoot: string, changedFiles: readonly CandidateChangedFile[]): Promise<CandidateDiffDecision>;
