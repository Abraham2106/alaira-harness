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
    campaignId: string;
    core: {
        version: string;
        commit: string;
        sourceDigest?: string;
    };
    host: {
        name: string;
        version: string;
        commit?: string;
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
    };
    profile: {
        baseDigest: string;
    };
    proposer: {
        kind: string;
        model?: string;
        maxTokens?: number;
        seed?: string;
        temperature?: number;
    };
    gate: {
        version: string;
        rules: string[];
        rho: number;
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
/**
 * Validate and write a manifest; refuses to overwrite, so a campaign id has exactly one manifest.
 * @returns The manifest digest.
 */
export declare function writeRunManifest(path: string, manifest: RunManifest): Promise<string>;
