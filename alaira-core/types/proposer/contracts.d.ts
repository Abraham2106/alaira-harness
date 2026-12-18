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
/**
 * One declared file change: the full new `content`, or with `delete` the removal of the file. A deletion carries empty
 * content, so byte accounting and digests that predate deletions read it unchanged.
 */
export interface ProfilePatch {
    readonly relativePath: string;
    readonly content: string;
    readonly delete?: true;
}
export interface ProposerCandidate {
    readonly candidateIndex: number;
    readonly worktreePath: string;
    readonly delta: readonly CandidateChangedFile[];
    readonly patches: readonly ProfilePatch[];
    readonly audit: CandidateAuditRecord;
    readonly admission: CandidateDiffDecision;
    /** Release the retained worktree once preflight/evaluation completes. */
    readonly cleanup?: () => Promise<void>;
}
export interface ProposeCandidateOptions {
    /** Retain worktree on disk until caller invokes `candidate.cleanup()` (for tool preflight). */
    readonly retainWorktree?: boolean;
}
export interface ScriptedProposerPatch extends ProfilePatch {
    readonly audit: CandidateAuditRecord;
}
/**
 * One slot of a scripted proposer's file: a patch, or `{"abstain":true}` to keep the profile, as a model proposer
 * does with `{"patches":[]}` under prompt v2. A slot missing from the file stays a fault (`NO_PATCHES`).
 */
export type ScriptedProposerSlot = ScriptedProposerPatch | {
    readonly abstain: true;
};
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
    /** The profile opted into skills: a proposer may also create `userland/skills/<name>/SKILL.md`. */
    readonly skillSurface?: true;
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
/** Harness components a profile may carry beside its prompts; the same path the DSH host reads. */
export declare const HARNESS_COMPONENTS_FILE = "userland/harness/components.json";
/** A skill file a proposer may create or delete; the same pattern the DSH host projects as a runtime skill. */
export declare const PROPOSER_SKILL_FILE: RegExp;
/** Whether the policy lets a proposer touch `path` at all: file kind, editable roots and fixed loadout. Content aside. */
export declare function proposerPathFilter(policy: ProposerEditPolicy): (path: string) => boolean;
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
    /** `ABSTAINED`: the proposer chose to change nothing, which is an outcome and not a violation. */
    readonly code: 'AUDIT_INVALID' | 'NO_PATCHES' | 'ADMISSION_DENIED' | 'NOT_CONFIGURED' | 'ABSTAINED';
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
/**
 * Bind Git-observed paths to the declared text and account UTF-8 bytes, not numstat lines. A deletion declares no text:
 * it counts as one changed file and zero bytes, so removing a large skill is never harder than keeping it.
 */
export declare function mapDeclaredPatchBytes(observed: readonly Pick<WorktreeChangedFile, 'relativePath'>[], patches: readonly ProfilePatch[]): CandidateChangedFile[];
export declare function mapWorktreeDelta(delta: readonly WorktreeChangedFile[]): CandidateChangedFile[];
