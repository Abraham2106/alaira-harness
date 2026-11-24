import { type Infer } from '../schema.ts';
export declare const LauncherConfigSchema: import("../schema.ts").Schema<{
    version: 1;
    campaignId: string;
    roots: {
        evaluator: string;
        proposer: string;
    };
    host: {
        kind: "dsh-sdk";
        command: string;
        args?: string[];
    };
    model: {
        model: string;
        provider: string;
    };
    gpu: {
        vendor: "nvidia";
        allowFallback: false;
        lockPath: string;
    };
    loop: {
        maxRounds: number;
        candidateCount: number;
        tauPar: number;
    };
    gate: {
        rho: number;
    };
    enabled?: boolean;
    events?: {
        jsonl: boolean;
    };
    telemetry?: {
        enabled: false;
    };
    run?: {
        proposer: {
            kind: "scripted";
            patchesFile: string;
        };
        goal: string;
        catalogDirectory: string;
        partitionSeed: string;
        repetitions: number;
        harnessProfile: string;
        baseProfileDirectory: string;
        identity: {
            driverId: string;
            modelId: string;
        };
        markActor: string;
        maxTokens?: number;
    };
}>;
export type LauncherConfig = Infer<typeof LauncherConfigSchema>;
/** Parse configuration text; throws `SchemaError` with every issue, or `SyntaxError` for invalid JSON. */
export declare function parseLauncherConfig(text: string): LauncherConfig;
