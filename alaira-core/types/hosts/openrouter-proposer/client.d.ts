export interface DraftRequest {
    readonly model: string;
    readonly prompt: string;
    readonly apiKey: string;
    readonly endpoint?: string;
    readonly signal: AbortSignal;
    readonly maxTokens: number;
    readonly temperature?: number;
    readonly seed?: number;
    /** Replaces the abortable timer used between 429 retries (tests). */
    readonly sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}
export interface DraftResponse {
    readonly text: string;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly reportedModel?: string;
    /** HTTP 429 responses retried before this draft; each was a model call without tokens. */
    readonly rateLimitedAttempts: number;
}
export interface ObservedCost {
    readonly unit: 'tokens';
    readonly total: number;
    readonly modelCalls: number;
    readonly complete: boolean;
}
/** Sanitized failure from one OpenRouter draft request; its cost is the observed lower bound. */
export declare class OpenRouterDraftError extends Error {
    readonly cost: ObservedCost;
    constructor(message: string, cost?: ObservedCost);
}
/** Delta-seconds or HTTP-date Retry-After, in milliseconds. */
export declare function retryAfterMs(header: string | null, now?: number): number | undefined;
/** Request one non-streaming, deterministic draft. The endpoint is an OpenAI-compatible base URL. */
export declare function requestDraft(input: DraftRequest): Promise<DraftResponse>;
