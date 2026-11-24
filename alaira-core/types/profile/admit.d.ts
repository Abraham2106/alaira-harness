import type { CandidateChangedFile, CandidateDiffDecision, HarnessEditDecision, HarnessProfile, SurfaceManifest } from './types.ts';
/** Paths never admissible even if mistakenly listed in Σ. */
export declare const FORBIDDEN_TOUCH_PREFIXES: readonly ["kernel/", "partitions/"];
export declare function isForbiddenHarnessTouch(relativePath: string): boolean;
/** Allow edits only under declared surfaces; deny on the first out-of-surface path.
 * @param profile Loaded harness profile version 1.
 * @param paths Relative posix paths the agent proposes to edit.
 */
export declare function admitHarnessEdit(profile: HarnessProfile, paths: readonly string[]): HarnessEditDecision;
/** Resolves a relative path inside the candidate worktree, refusing symlinks and escapes (port; see `worktree.ts`). */
export type ContainedPathResolver = (relativePosix: string) => Promise<string | {
    error: string;
}>;
/**
 * Admite δ solo cuando touches(δ) ⊆ Σ, |δ| ≤ B y cada ruta queda confinada al worktree sin symlinks.
 * Pure apart from the injected resolver; the worktree-backed entry point is `admitCandidateDiff` in `worktree.ts`.
 * @param manifest Surface manifest with Σ, B y digest canónico.
 * @param changedFiles Relative paths and per-file diff byte counts.
 * @param resolveContained Confinement check for each path.
 */
export declare function admitCandidateDiffWith(manifest: SurfaceManifest, changedFiles: readonly CandidateChangedFile[], resolveContained: ContainedPathResolver): Promise<CandidateDiffDecision>;
