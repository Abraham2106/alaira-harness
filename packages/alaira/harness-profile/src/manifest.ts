import { createHash } from 'node:crypto'
import type { HarnessProfile, SurfaceManifest } from './types.ts'

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const record = value as Record<string, unknown>
  if (Object.getPrototypeOf(record) !== Object.prototype && Object.getPrototypeOf(record) !== null) return value
  const sorted: Record<string, unknown> = Object.create(null) as Record<string, unknown>
  for (const key of Object.keys(record).sort()) sorted[key] = canonicalValue(record[key])
  return sorted
}

function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalValue(value))
}

/** Fields that define Σ and B for canonical manifest identity; host-only fields are excluded. */
export function manifestPayload(profile: HarnessProfile): Record<string, unknown> {
  return {
    version: profile.version,
    id: profile.id,
    surfaces: profile.surfaces,
    fixed: profile.fixed,
    budget: profile.budget,
  }
}

/** SHA-256 digest over the canonical surface manifest (Σ + B + fixed loadout names). */
export function computeManifestDigest(profile: HarnessProfile): string {
  return createHash('sha256').update(stableStringify(manifestPayload(profile)), 'utf8').digest('hex')
}

/** Attach the canonical manifest digest to a loaded profile. */
export function buildSurfaceManifest(profile: HarnessProfile): SurfaceManifest {
  return { ...profile, digest: computeManifestDigest(profile) }
}
