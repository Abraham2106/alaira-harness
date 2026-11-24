import { type Infer } from '../schema.ts';
export declare const RunManifestSchema: import("../schema.ts").Schema<{
    campaignId: string;
    version: 1;
    proposer: {
        kind: string;
        seed?: string;
        temperature?: number;
    };
    createdAt: string;
    core: {
        version: string;
        commit: string;
    };
    host: {
        version: string;
        name: string;
        commit?: string;
    };
    model: {
        model: string;
        provider: string;
        identitySource: string;
        weightsSha256?: string;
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
        planDigest: string;
        repetitions: number;
        maxTokens?: number;
    };
    profile: {
        baseDigest: string;
    };
    gate: {
        rho: number;
        version: string;
        rules: string[];
    };
    exporters: string[];
}>;
export type RunManifest = Infer<typeof RunManifestSchema>;
/** Canonical SHA-256 of a validated manifest, recorded in reports and preregistration checks. */
export declare function runManifestDigest(manifest: RunManifest): string;
/**
 * Validate and write a manifest; refuses to overwrite, so a campaign id has exactly one manifest.
 * @returns The manifest digest.
 */
export declare function writeRunManifest(path: string, manifest: RunManifest): Promise<string>;
