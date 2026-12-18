import type { CandidateChangedFile, CandidateDiffDecision } from '../profile/index.ts';
import type { ModelTokenCost } from '../tasks/ports.ts';
import type { EditableSurface, EvidencePackage, FailurePhi } from './miner.ts';
import type { WorktreeChangedFile } from './worktree.ts';
export interface CandidateAuditRecord {
    readonly targetSignature: string;
    readonly surface: EditableSurface;
    readonly expectedEffect: string;
    readonly regressionRisks: readonly string[];
}
export interface ProposerCandidate {
    readonly candidateIndex: number;
    readonly worktreePath: string;
    readonly delta: readonly CandidateChangedFile[];
    readonly patches: readonly {
        readonly relativePath: string;
        readonly content: string;
    }[];
    readonly audit: CandidateAuditRecord;
    readonly admission: CandidateDiffDecision;
    /** Release the retained worktree once preflight/evaluation completes. */
    readonly cleanup?: () => Promise<void>;
}
export interface ProposeCandidateOptions {
    /** Retain worktree on disk until caller invokes `candidate.cleanup()` (for tool preflight). */
    readonly retainWorktree?: boolean;
}
export interface ScriptedProposerPatch {
    readonly relativePath: string;
    readonly content: string;
    readonly audit: CandidateAuditRecord;
}
/** Host-projected edit policy; excludes integrity roots and protected file contents. */
export interface ProposerEditPolicy {
    readonly manifestId: string;
    readonly manifestDigest: string;
    readonly editablePaths: readonly string[];
    readonly fixedLoadout: {
        readonly prompts: readonly string[];
        readonly tools: readonly string[];
        readonly guards: readonly string[];
    };
    readonly budget: Readonly<{
        readonly maxFilesChanged: number;
        readonly maxDiffBytes: number;
        readonly maxFileBytes: number;
    }>;
}
export interface ProposerDriverContext {
    readonly editableFiles?: readonly EditableProposerFile[];
    readonly candidateIndex?: number;
    readonly evidence: EvidencePackage;
    readonly targetPhi?: FailurePhi;
    readonly editPolicy: ProposerEditPolicy;
}
export interface EditableProposerFile {
    readonly relativePath: string;
    readonly digest: string;
    readonly content: string;
}
/**
 * Bounded projection. Filling it does not waive verification of later archive entries.
 * `accepts` is the evaluator's own artifact check: a file it would not evaluate is never shown as editable, so the
 * proposer cannot draft a change the evaluator would drop.
 */
export declare function createEditableProposerProjection(policy: ProposerEditPolicy, accepts?: (path: string, content: string) => boolean): {
    add(file: EditableProposerFile): void;
    addVerifiedBytes(artifact: {
        readonly path: string;
        readonly digest: string;
    }, content: Buffer): void;
    finish(): readonly EditableProposerFile[];
};
export declare function projectEditableFiles(files: readonly EditableProposerFile[], policy: ProposerEditPolicy, accepts?: (path: string, content: string) => boolean): readonly EditableProposerFile[];
export declare class ProposerAdapterError extends Error {
    readonly code: 'AUDIT_INVALID' | 'NO_PATCHES' | 'ADMISSION_DENIED' | 'NOT_CONFIGURED';
    constructor(code: ProposerAdapterError['code'], message: string);
}
/** Loop-facing proposer session; a host adapter implements it over its own model or agent drivers. */
export interface ProposerSession {
    proposeCandidate(candidateIndex: number, options?: ProposeCandidateOptions): Promise<ProposerCandidate>;
    cancel(): Promise<void>;
    readonly cost: ModelTokenCost;
}
export declare function assertProposerSampling(seed: string | undefined, temperature: number | undefined): void;
/** Versioned, campaign-id-independent schedule; excludes llama.cpp's random-seed sentinel. */
export declare function deriveProposerSeed(seed: string, roundNumber: number, candidateIndex: number): number;
/** Bind Git-observed paths to the declared text and account UTF-8 bytes, not numstat lines. */
export declare function mapDeclaredPatchBytes(observed: readonly Pick<WorktreeChangedFile, 'relativePath'>[], patches: readonly {
    readonly relativePath: string;
    readonly content: string;
}[]): CandidateChangedFile[];
export declare function mapWorktreeDelta(delta: readonly WorktreeChangedFile[]): CandidateChangedFile[];
