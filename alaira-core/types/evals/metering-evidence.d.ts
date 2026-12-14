import type { ModelMeteringEvidence } from '../tasks/ports.ts';
export declare const meteringEvidenceSchema: import("../schema.ts").Schema<{
    attempts: {
        cacheReadTokens: number | null;
        cacheWriteTokens: number | null;
        finishReason: "aborted" | "error" | "max-tokens" | "stop" | "tool-calls" | null;
        generationId: null;
        outputTokens: number | null;
        reportedTotalTokens: number | null;
        state: "committed" | "interrupted" | "uncommitted";
        step: number | null;
        turn: number | null;
        uncachedInputTokens: number | null;
    }[];
    retriesStarted: number;
    retryEvents: number;
}>;
/** Check independent evidence against the subject's cost without filling missing buckets. */
export declare function reconcilesMetering(evidence: ModelMeteringEvidence, calls: number, total: number, complete: boolean, usage?: {
    readonly inputTokens: number;
    readonly outputTokens: number;
}): boolean;
