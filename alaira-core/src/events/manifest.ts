/**
 * Run manifest (ADR-D6, docs/proyecto/04 §7.3): every digest and version that identifies a campaign, written once at
 * the start so that another person can repeat the run or see exactly why they cannot.
 */
import { createHash } from 'node:crypto'
import { lstat, mkdir, open } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'
import { s, type Infer } from '../schema.ts'

const sha256 = s.string().regex(/^[a-f0-9]{64}$/)
const label = s.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/@+-]{0,199}$/)

export const RunManifestSchema = s.strictObject({
  version: s.literal(1),
  campaignId: label,
  createdAt: s.isoDateTime(),
  core: s.strictObject({ commit: label, version: label, sourceDigest: sha256.optional() }),
  host: s.strictObject({ name: label, version: label, commit: label.optional() }),
  model: s.strictObject({ provider: label, model: label, weightsSha256: sha256.optional(), identitySource: label }),
  evaluator: s.strictObject({ version: label, fingerprint: sha256, imageDigest: label.optional() }),
  tasks: s.strictObject({ catalogHash: sha256, splitsHash: sha256, partitionSeed: label }),
  plan: s.strictObject({ planDigest: sha256, repetitions: s.number().int().positive(), maxTokens: s.number().int().positive().optional() }),
  profile: s.strictObject({ baseDigest: sha256 }),
  proposer: s.strictObject({ kind: label, seed: label.optional(), temperature: s.number().nonnegative().optional(), model: label.optional(), maxTokens: s.number().int().positive().optional() }),
  loop: s.strictObject({ maxRounds: s.number().int().positive(), candidateCount: s.number().int().positive(), tauPar: s.number().int().positive() }).optional(),
  goal: s.string().optional(),
  markActor: label.optional(),
  gate: s.strictObject({
    version: label, rules: s.array(label).max(8), rho: s.number().nonnegative(),
    r2AuditCoverage: s.enum(['unavailable', 'required']).optional(),
  }),
  exporters: s.array(label).max(8),
})

export type RunManifest = Infer<typeof RunManifestSchema>

/** Canonical SHA-256 of a validated manifest, recorded in reports and preregistration checks. */
export function runManifestDigest(manifest: RunManifest): string {
  return createHash('sha256').update(JSON.stringify(RunManifestSchema.parse(manifest))).digest('hex')
}

/**
 * Validate and write a manifest; refuses to overwrite, so a campaign id has exactly one manifest.
 * @returns The manifest digest.
 */
export async function writeRunManifest(path: string, manifest: RunManifest): Promise<string> {
  if (!isAbsolute(path)) throw new Error('run-manifest: absolute path required')
  const parsed = RunManifestSchema.parse(manifest)
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const file = await open(path, 'wx', 0o600)
  try { await file.writeFile(`${JSON.stringify(parsed, null, 2)}\n`) } finally { await file.close() }
  if ((await lstat(path)).isSymbolicLink()) throw new Error('run-manifest: path must not be a symbolic link')
  return runManifestDigest(parsed)
}
