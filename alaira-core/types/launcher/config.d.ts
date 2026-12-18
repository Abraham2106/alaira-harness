import { type Infer } from '../schema.ts';
/**
 * Replaces `${ALAIRA_ROOT}` (the workspace folder) in every string of a parsed configuration, so versioned files carry
 * no machine path. An unset variable is an error, never an empty path.
 */
export declare function expandLocalPaths(value: unknown, env?: Readonly<Record<string, string | undefined>>): unknown;
export declare const LauncherConfigSchema: import("../schema.ts").Schema<{
    campaignId: string;
    enabled?: boolean;
    events?: {
        jsonl: boolean;
    };
    gate: {
        kappa?: number;
        rho: number;
    };
    gpu: {
        allowFallback: false;
        lockPath: string;
        vendor: "nvidia";
    };
    host: {
        args?: string[];
        command: string;
        kind: "dsh-sdk";
    } | {
        kind: "openrouter";
        maxTokens: number;
    };
    loop: {
        candidateCount: number;
        costBudget?: number;
        maxRounds: number;
        tauPar: number;
    };
    model: {
        contextWindow?: number;
        model: string;
        provider: string;
    };
    roots: {
        evaluator: string;
        proposer: string;
    };
    run?: {
        baseProfileDirectory: string;
        catalogDirectory: string;
        evaluationOnly?: true;
        goal: string;
        harnessProfile: string;
        identity: {
            driverId: string;
            modelId: string;
        };
        markActor: string;
        maxTokens?: number;
        outcomeProtocol?: "v1" | "v2";
        partitionSeed: string;
        proposer: {
            kind: "scripted";
            patchesFile: string;
        } | {
            history?: boolean;
            kind: "openrouter";
            maxTokens: number;
            meter?: boolean;
            model: string;
            prompt?: "v1" | "v2";
            seed?: string;
            temperature?: number;
        };
        repetitions: number;
        taskTokenBudget?: number;
    };
    telemetry?: {
        enabled: false;
    };
    version: 1;
}>;
export type LauncherConfig = Infer<typeof LauncherConfigSchema>;
/** Parse configuration text; throws `SchemaError` with every issue, or `SyntaxError` for invalid JSON. */
export declare function parseLauncherConfig(text: string): LauncherConfig;
