/**
 * Proposer draft format (ADR-D8, ADR-D11): the only thing that leaves a proposer — integrated, external or containerised —
 * is this JSON, parsed strictly and checked against the edit policy the core projected. Pure.
 */
import type { ProposerDriverContext, ScriptedProposerPatch } from './contracts.ts';
export declare const DraftOutputSchema: import("../schema.ts").Schema<{
    patches: {
        audit: {
            expectedEffect: string;
            regressionRisks: string[];
            surface: "harness" | "prompt" | "skill";
            targetSignature: string;
        };
        content?: string;
        delete?: true;
        relativePath: string;
    }[];
}>;
/** Audit target for a change that only removes or shortens text, which needs no failure group to justify it. */
export declare const SIMPLIFY_TARGET = "simplify";
/** The format shown by proposer prompt v1, kept so that campaigns recorded under it resume with the same text. */
export declare const OUTPUT_FORMAT_V1 = "{\"patches\":[{\"relativePath\":\"userland/prompts/<file>.txt\",\"content\":\"<full new file>\",\"audit\":{\"targetSignature\":\"...\",\"surface\":\"prompt|skill\",\"expectedEffect\":\"...\",\"regressionRisks\":[\"...\"]}}]}";
export declare const OUTPUT_FORMAT = "{\"patches\":[{\"relativePath\":\"userland/prompts/<file>.txt\",\"content\":\"<full new file>\",\"audit\":{\"targetSignature\":\"<signatureKey or simplify>\",\"surface\":\"prompt|skill|harness\",\"expectedEffect\":\"...\",\"regressionRisks\":[\"...\"]}}]}";
export declare class DraftRejectedError extends Error {
    readonly code: 'MALFORMED' | 'OUTSIDE_POLICY' | 'BUDGET' | 'EMPTY' | 'RUNNABLE_FAILED' | 'AUDIT';
    constructor(code: 'MALFORMED' | 'OUTSIDE_POLICY' | 'BUDGET' | 'EMPTY' | 'RUNNABLE_FAILED' | 'AUDIT', message: string);
}
export interface DraftValidationOptions {
    /**
     * Require each audit.targetSignature to name an editable evidence group, or `simplify` for a deletion or a shortening.
     * Off by default so that adapters and recorded drafts keep their earlier meaning.
     */
    readonly requireTargetSignature?: boolean;
    /** Every path of the base profile, shown or not: a new skill may not take the place of a file the proposer never saw. */
    readonly existingPaths?: ReadonlySet<string>;
}
/** Parse a draft without the edit policy: the shape a recorded draft had when its digest was journaled. */
export declare function parseDraft(raw: unknown): readonly ScriptedProposerPatch[];
/** Validate a draft against the policy the core projected; returns patches the host can admit. */
export declare function validateDraft(raw: unknown, context: ProposerDriverContext, options?: DraftValidationOptions): readonly ScriptedProposerPatch[];
