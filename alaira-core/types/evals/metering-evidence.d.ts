import type { ModelMeteringEvidence } from '../tasks/ports.ts';
export declare const meteringEvidenceSchema: import("../schema.ts").Schema<{
    attempts: {
        state: "committed" | "interrupted" | "uncommitted";
        turn: number | null;
        step: number | null;
        finishReason: "error" | "stop" | "tool-calls" | "max-tokens" | "aborted" | null;
        generationId: null;
        uncachedInputTokens: number | null;
        outputTokens: number | null;
        cacheReadTokens: number | null;
        cacheWriteTokens: number | null;
        reportedTotalTokens: number | null;
    }[];
    retriesStarted: number;
    retryEvents: number;
}>;
/** Check independent evidence against the subject's cost without filling missing buckets. */
export declare function reconcilesMetering(evidence: ModelMeteringEvidence, calls: number, total: number, complete: boolean, usage?: {
    readonly inputTokens: number;
    readonly outputTokens: number;
}): boolean;
