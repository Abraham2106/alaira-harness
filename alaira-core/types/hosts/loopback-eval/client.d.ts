import type { ModelTokenCost } from '../../tasks/ports.ts';
export declare function loopbackBaseUrl(value: string): string;
export interface Completion {
    readonly content: string;
    readonly finishReason: string;
    readonly cost: ModelTokenCost;
    readonly usage?: {
        readonly inputTokens: number;
        readonly outputTokens: number;
    };
}
export declare function completeLoopback(baseUrl: string, body: Readonly<Record<string, unknown>>, signal: AbortSignal, maximum?: number): Promise<Completion>;
