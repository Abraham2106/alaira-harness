import { type Infer } from '../schema.ts';
export declare const RunManifestSchema: import("../schema.ts").Schema<{
    campaignId: string;
    core: {
        commit: string;
        sourceDigest?: string;
        version: string;
    };
    createdAt: string;
    evaluator: {
        fingerprint: string;
        imageDigest?: string;
        version: string;
    };
    exporters: string[];
    gate: {
        kappa?: number;
        r2AuditCoverage?: "required" | "unavailable";
        rho: number;
        rules: string[];
        version: string;
    };
    goal?: string;
    host: {
        commit?: string;
        name: string;
        version: string;
    };
    loop?: {
        candidateCount: number;
        costBudget?: number;
        maxRounds: number;
        tauPar: number;
    };
    markActor?: string;
    model: {
        identitySource: string;
        model: string;
        provider: string;
        weightsSha256?: string;
    };
    plan: {
        evaluationOnly?: true;
        maxTokens?: number;
        outcomeProtocol?: "v1" | "v2";
        planDigest: string;
        repetitions: number;
        taskConcurrency?: number;
        taskTokenBudget?: number;
    };
    profile: {
        baseDigest: string;
    };
    proposer: {
        history?: boolean;
        kind: string;
        maxTokens?: number;
        meter?: boolean;
        model?: string;
        prompt?: "v2";
        seed?: string;
        temperature?: number;
    };
    tasks: {
        catalogHash: string;
        partitionSeed: string;
        splitsHash: string;
    };
    version: 1;
}>;
export type RunManifest = Infer<typeof RunManifestSchema>;
/** Canonical SHA-256 of a validated manifest, recorded in reports and preregistration checks. */
export declare function runManifestDigest(manifest: RunManifest): string;
/** Only an absent canonical path denotes an uninitialized campaign. */
export declare function readRunManifest(path: string): Promise<RunManifest | null>;
/** Publish complete bytes under the canonical name once, without replacing another writer. */
export declare function writeRunManifest(path: string, manifest: RunManifest): Promise<string>;
