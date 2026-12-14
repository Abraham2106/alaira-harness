export interface DraftRequest {
    readonly model: string;
    readonly prompt: string;
    readonly apiKey: string;
    readonly endpoint?: string;
    readonly signal: AbortSignal;
    readonly maxTokens: number;
    readonly temperature?: number;
    readonly seed?: number;
}
export interface DraftResponse {
    readonly text: string;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly reportedModel?: string;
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
/** Request one non-streaming, deterministic draft. The endpoint is an OpenAI-compatible base URL. */
export declare function requestDraft(input: DraftRequest): Promise<DraftResponse>;
