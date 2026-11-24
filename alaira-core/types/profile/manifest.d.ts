import type { HarnessProfile, SurfaceManifest } from './types.ts';
/** Fields that define Σ and B for canonical manifest identity; host-only fields are excluded. */
export declare function manifestPayload(profile: HarnessProfile): Record<string, unknown>;
/** SHA-256 digest over the canonical surface manifest (Σ + B + fixed loadout names). */
export declare function computeManifestDigest(profile: HarnessProfile): string;
/** Attach the canonical manifest digest to a loaded profile. */
export declare function buildSurfaceManifest(profile: HarnessProfile): SurfaceManifest;
