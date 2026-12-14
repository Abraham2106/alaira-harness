import { type Infer } from '../schema.ts';
export declare const RunManifestSchema: import("../schema.ts").Schema<{
    version: 1;
    createdAt: string;
    model: {
        provider: string;
        model: string;
        identitySource: string;
        weightsSha256?: string;
    };
    host: {
        name: string;
        version: string;
        commit?: string;
    };
    campaignId: string;
    core: {
        version: string;
        commit: string;
        sourceDigest?: string;
    };
    evaluator: {
        version: string;
        fingerprint: string;
        imageDigest?: string;
    };
    tasks: {
        catalogHash: string;
        splitsHash: string;
        partitionSeed: string;
    };
    plan: {
        repetitions: number;
        planDigest: string;
        maxTokens?: number;
        outcomeProtocol?: "v1" | "v2";
        taskConcurrency?: number;
    };
    profile: {
        baseDigest: string;
    };
    proposer: {
        kind: string;
        model?: string;
        maxTokens?: number;
        seed?: string;
        history?: boolean;
        temperature?: number;
    };
    gate: {
        version: string;
        rules: string[];
        rho: number;
        r2AuditCoverage?: "required" | "unavailable";
    };
    exporters: string[];
    loop?: {
        maxRounds: number;
        candidateCount: number;
        tauPar: number;
    };
    goal?: string;
    markActor?: string;
}>;
export type RunManifest = Infer<typeof RunManifestSchema>;
/** Canonical SHA-256 of a validated manifest, recorded in reports and preregistration checks. */
export declare function runManifestDigest(manifest: RunManifest): string;
/** Only an absent canonical path denotes an uninitialized campaign. */
export declare function readRunManifest(path: string): Promise<RunManifest | null>;
/** Publish complete bytes under the canonical name once, without replacing another writer. */
export declare function writeRunManifest(path: string, manifest: RunManifest): Promise<string>;
