export interface LlamaTarget {
    readonly baseUrl: string;
    readonly model: string;
    readonly weights: string;
    /** llama.cpp device id; it must name an NVIDIA GPU. */
    readonly device: string;
    readonly reasoningBudget?: number;
}
/** Spawn and reap one owned model process under the surrounding CLI's GPU lock. */
export declare function withLlama<T>(command: string, target: LlamaTarget, gpuLayers: number | 'auto', logPath: string, signal: AbortSignal, operation: () => Promise<T>): Promise<T>;
