import type { Variant } from '../evals/types.ts';
declare const EvalConfigSchema: import("../schema.ts").Schema<{
    gpu?: {
        lockPath: string;
    };
    host: {
        command: string;
        kind: "dsh-sdk";
        nodeArgs?: string[];
        nodePath?: string;
        patches?: string[];
    } | {
        command: string;
        device: string;
        gpuLayers?: number;
        kind: "llama.cpp";
        routes: {
            baseUrl: string;
            key: string;
            weights: string;
        }[];
    };
    judge?: {
        baseUrl: string;
        calibrationPath?: string;
        gpuLayers?: number | "auto";
        kind: "loopback";
        model: string;
        provider: string;
        weights?: string;
    };
    profileDirectory?: string;
    repository?: string;
    reservedCatalogDirectory: string;
    roots: {
        evaluator: string;
    };
    runId: string;
    suiteDirectory: string;
    turnTimeoutMs?: number;
    variants: unknown[];
    version: 1;
}>;
type ConfigShape = typeof EvalConfigSchema['_type'];
export type EvalConfig = Omit<ConfigShape, 'variants'> & {
    readonly variants: readonly Variant[];
};
export declare function parseEvalConfig(raw: unknown): EvalConfig;
export {};
