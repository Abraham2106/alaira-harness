import type { CheckStatus, TaskCheck, TaskLimits } from './types.ts';
/** Captured Git output after validation. */
export interface NormalizedGitArtifact {
    readonly status: string | null;
    readonly diff: string | null;
}
/** Candidate artifact after path normalization and limit checks. */
export interface NormalizedArtifact {
    readonly text: string | null;
    readonly files: ReadonlyMap<string, string>;
    readonly filesProvided: boolean;
    readonly deletedFiles: readonly string[];
    readonly git: NormalizedGitArtifact | null;
}
/** Build one verifier observation. */
export declare function check(id: string, status: CheckStatus, detail?: string | null): TaskCheck;
/**
 * Validate and normalize an explicit candidate artifact.
 * @param raw Caller-supplied artifact; validated at this test-data boundary.
 * @param limits Resolved task limits.
 * @returns Normalized artifact plus its deterministic hash.
 */
export declare function normalizeArtifact(raw: unknown, limits: TaskLimits): {
    artifact: NormalizedArtifact;
    hash: string;
};
