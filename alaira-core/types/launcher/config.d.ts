import { type Infer } from '../schema.ts';
/**
 * Replaces `${ALAIRA_ROOT}` (the workspace folder) in every string of a parsed configuration, so versioned files carry
 * no machine path. An unset variable is an error, never an empty path.
 */
export declare function expandLocalPaths(value: unknown, env?: Readonly<Record<string, string | undefined>>): unknown;
export declare const LauncherConfigSchema: import("../schema.ts").Schema<{
    version: 1;
    model: {
        provider: string;
        model: string;
    };
    host: {
        kind: "dsh-sdk";
        command: string;
        args?: string[];
    } | {
        kind: "openrouter";
        maxTokens: number;
    };
    campaignId: string;
    loop: {
        maxRounds: number;
        candidateCount: number;
        tauPar: number;
    };
    gate: {
        rho: number;
    };
    roots: {
        evaluator: string;
        proposer: string;
    };
    gpu: {
        vendor: "nvidia";
        allowFallback: false;
        lockPath: string;
    };
    run?: {
        repetitions: number;
        partitionSeed: string;
        proposer: {
            kind: "scripted";
            patchesFile: string;
        } | {
            kind: "openrouter";
            model: string;
            maxTokens: number;
            seed?: string;
            history?: boolean;
            temperature?: number;
        };
        goal: string;
        markActor: string;
        identity: {
            driverId: string;
            modelId: string;
        };
        catalogDirectory: string;
        harnessProfile: string;
        baseProfileDirectory: string;
        maxTokens?: number;
        outcomeProtocol?: "v1" | "v2";
    };
    events?: {
        jsonl: boolean;
    };
    enabled?: boolean;
    telemetry?: {
        enabled: false;
    };
}>;
export type LauncherConfig = Infer<typeof LauncherConfigSchema>;
/** Parse configuration text; throws `SchemaError` with every issue, or `SyntaxError` for invalid JSON. */
export declare function parseLauncherConfig(text: string): LauncherConfig;
