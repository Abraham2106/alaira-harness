import { type HarnessProfile } from '../profile/index.ts';
export declare class CandidateWorktreeError extends Error {
    readonly code: 'GIT_FAILED' | 'DIRTY_OUTSIDE_SIGMA' | 'WRITE_OUTSIDE_WORKTREE' | 'INVALID_PATH';
    constructor(code: CandidateWorktreeError['code'], message: string);
}
export interface CandidateWorktreeHandle {
    readonly gitRoot: string;
    readonly worktreePath: string;
    readonly branchName: string;
    finish(): Promise<void>;
    cancel(): Promise<void>;
}
/** Inspect the exact unstaged/staged paths, not quoted line-oriented Git presentation. */
export declare function assertWorktreeSigmaClean(worktreePath: string, profile: HarnessProfile): Promise<readonly string[]>;
/** Write a userland file relative to the worktree root; refuses paths outside the tree. */
export declare function writeUserlandFile(worktreePath: string, relativePath: string, body: string, profile: HarnessProfile): Promise<void>;
/**
 * Remove one userland file relative to the worktree root. Only a regular file is removed: a symlink (to a file or a
 * directory) or any other entry is refused, and so is a symlinked parent. Returns false when the file is already absent.
 */
export declare function removeUserlandFile(worktreePath: string, relativePath: string, profile: HarnessProfile): Promise<boolean>;
export interface WorktreeChangedFile {
    readonly relativePath: string;
    readonly diffBytes: number;
}
/**
 * Exact staged paths. The legacy diffBytes field still carries the textual line count here; the archive
 * evaluation also checks actual UTF-8 patch bytes before dispatch.
 */
export declare function extractWorktreeDelta(worktreePath: string): Promise<readonly WorktreeChangedFile[]>;
export interface CreateCandidateWorktreeOptions {
    readonly gitRoot: string;
    readonly roundId: string;
    readonly candidateIndex: number;
    readonly profile: HarnessProfile;
}
/**
 * Materialize `.runtime/candidates/<roundId>-<j>` as a linked worktree on a fresh branch.
 * Caller supplies an isolated gitRoot (tmpdir); never the interactive sessions tree.
 */
export declare function createCandidateWorktree(options: CreateCandidateWorktreeOptions): Promise<CandidateWorktreeHandle>;
/** Bootstrap a disposable git repo with baseline userland for isolated proposer tests. */
export declare function initFixtureGitRepo(root: string, seedPaths: Readonly<Record<string, string>>): Promise<void>;
