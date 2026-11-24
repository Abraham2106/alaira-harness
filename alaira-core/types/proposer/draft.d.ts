/**
 * Proposer draft format (ADR-D8, ADR-D11): the only thing that leaves a proposer — integrated, external or containerised —
 * is this JSON, parsed strictly and checked against the edit policy the core projected. Pure.
 */
import type { ProposerDriverContext, ScriptedProposerPatch } from './contracts.ts';
export declare const DraftOutputSchema: import("../schema.ts").Schema<{
    patches: {
        relativePath: string;
        content: string;
        audit: {
            targetSignature: string;
            surface: "prompt" | "skill";
            expectedEffect: string;
            regressionRisks: string[];
        };
    }[];
}>;
export declare const OUTPUT_FORMAT = "{\"patches\":[{\"relativePath\":\"userland/prompts/<file>.txt\",\"content\":\"<full new file>\",\"audit\":{\"targetSignature\":\"...\",\"surface\":\"prompt|skill\",\"expectedEffect\":\"...\",\"regressionRisks\":[\"...\"]}}]}";
export declare class DraftRejectedError extends Error {
    readonly code: 'MALFORMED' | 'OUTSIDE_POLICY' | 'BUDGET' | 'EMPTY' | 'RUNNABLE_FAILED';
    constructor(code: 'MALFORMED' | 'OUTSIDE_POLICY' | 'BUDGET' | 'EMPTY' | 'RUNNABLE_FAILED', message: string);
}
/** Validate a draft against the policy the core projected; returns patches the host can admit. */
export declare function validateDraft(raw: unknown, context: ProposerDriverContext): readonly ScriptedProposerPatch[];
