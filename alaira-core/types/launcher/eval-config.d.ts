import type { Variant } from '../evals/types.ts';
declare const EvalConfigSchema: import("../schema.ts").Schema<{
    runId: string;
    version: 1;
    host: {
        kind: "dsh-sdk";
        command: string;
        patches?: string[];
        nodePath?: string;
        nodeArgs?: string[];
    } | {
        kind: "llama.cpp";
        device: string;
        command: string;
        routes: {
            key: string;
            weights: string;
            baseUrl: string;
        }[];
        gpuLayers?: number;
    };
    roots: {
        evaluator: string;
    };
    suiteDirectory: string;
    reservedCatalogDirectory: string;
    variants: unknown[];
    judge?: {
        provider: string;
        model: string;
        kind: "loopback";
        baseUrl: string;
        weights?: string;
        gpuLayers?: number | "auto";
        calibrationPath?: string;
    };
    turnTimeoutMs?: number;
    gpu?: {
        lockPath: string;
    };
    repository?: string;
    profileDirectory?: string;
}>;
type ConfigShape = typeof EvalConfigSchema['_type'];
export type EvalConfig = Omit<ConfigShape, 'variants'> & {
    readonly variants: readonly Variant[];
};
export declare function parseEvalConfig(raw: unknown): EvalConfig;
export {};
