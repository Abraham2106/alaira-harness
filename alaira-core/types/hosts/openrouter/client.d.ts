import type { ModelTokenCost } from '../../tasks/ports.ts';
export interface OpenRouterRequest {
    readonly model: string;
    readonly messages: readonly {
        readonly role: 'system' | 'user';
        readonly content: string;
    }[];
    readonly maxTokens: number;
    readonly apiKey: string;
    readonly signal: AbortSignal;
    readonly responseFormat?: Readonly<Record<string, unknown>>;
}
export interface OpenRouterCompletion {
    readonly text: string;
    readonly finishReason: string;
    readonly cost: ModelTokenCost;
    readonly usage?: {
        readonly inputTokens: number;
        readonly outputTokens: number;
    };
    readonly billedUsd?: number;
    readonly reportedModel?: string;
    readonly provider?: string;
}
type ErrorCode = 'BUDGET' | 'RATE_LIMIT' | 'HTTP' | 'TRANSPORT' | 'CANCELLED' | 'INVALID_RESPONSE' | 'INVALID_REQUEST';
/** Sanitized error: response bodies, credentials and underlying transport messages are never included. */
export declare class OpenRouterCompletionError extends Error {
    readonly code: ErrorCode;
    readonly cost: ModelTokenCost;
    readonly billedUsd?: number;
    readonly retryAfterMs?: number;
    constructor(message: string, code: ErrorCode, cost: ModelTokenCost, options?: {
        readonly billedUsd?: number;
        readonly retryAfterMs?: number;
    });
}
/** One deterministic request. Retries and budget policy are owned by the caller. */
export declare function completeOpenRouter(input: OpenRouterRequest): Promise<OpenRouterCompletion>;
export {};
