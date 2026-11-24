import type { CandidateGitArtifact, TaskLimits } from './types.ts';
/** Host-selected Git executable, with no caller-selected commands, environment, remotes or templates. */
export declare class GitSnapshotter {
    private readonly executable;
    /** Host-selected executable included in evaluator identity. */
    get executionIdentity(): string;
    constructor(executable: string);
    /** Probe the explicitly selected binary without installing or authenticating anything. */
    available(signal: AbortSignal): Promise<boolean>;
    /** Capture a real status/diff against immutable fixture data using fixed local Git operations.
     * @param fixtures Host-selected input files; control files and unsafe portable paths are refused.
     * @param outputs Only files written through the evaluation tool, never a model-authored status/diff.
     * @param limits Bounds apply to both input/output maps and the complete captured artifact.
     * @param signal Cancellation propagates to commands; cleanup is awaited before returning or rejecting.
     * @returns Native porcelain status and diff. No commit, file or configuration touches the user's repository.
     * @throws On unavailable Git, invalid data, command/output limits or failed cleanup; no snapshot is fabricated.
     */
    capture(fixtures: Readonly<Record<string, string>>, outputs: Readonly<Record<string, string>>, limits: TaskLimits, signal: AbortSignal): Promise<CandidateGitArtifact>;
    private path;
    private command;
}
