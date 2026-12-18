import { stringifyProfile } from '../profile/canonical.ts'
import { createHash } from 'node:crypto'
import type { HarnessProfile, SurfaceManifest } from './types.ts'

/** Fields that define Σ and B for canonical manifest identity; host-only fields are excluded. */
export function manifestPayload(profile: HarnessProfile): Record<string, unknown> {
  return {
    version: profile.version,
    id: profile.id,
    surfaces: profile.surfaces,
    fixed: profile.fixed,
    budget: profile.budget,
    // Present only when on, so prompt-only manifests keep their digest.
    ...(profile.skillSurface === true ? { skillSurface: true } : {}),
  }
}

/** SHA-256 digest over the canonical surface manifest (Σ + B + fixed loadout names). */
export function computeManifestDigest(profile: HarnessProfile): string {
  return createHash('sha256').update(stringifyProfile(manifestPayload(profile)), 'utf8').digest('hex')
}

/** Attach the canonical manifest digest to a loaded profile. */
export function buildSurfaceManifest(profile: HarnessProfile): SurfaceManifest {
  return { ...profile, digest: computeManifestDigest(profile) }
}
