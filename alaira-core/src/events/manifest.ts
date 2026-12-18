/**
 * Run manifest (ADR-D6, docs/proyecto/04 §7.3): every digest and version that identifies a campaign, written once at
 * the start so that another person can repeat the run or see exactly why they cannot.
 */
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, mkdir, open, rm } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'
import { s, type Infer } from '../schema.ts'
import { isCampaignTaskConcurrency } from '../tasks/ports.ts'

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
  plan: s.strictObject({
    planDigest: sha256, repetitions: s.number().int().positive(), maxTokens: s.number().int().positive().optional(),
    outcomeProtocol: s.enum(['v1', 'v2']).optional(),
    taskTokenBudget: s.number().int().positive().refine(Number.isSafeInteger, { message: 'expected safe token budget' }).optional(),
    taskConcurrency: s.number().refine(value => isCampaignTaskConcurrency(value) && value > 1,
      { message: 'expected an explicit concurrent width between 2 and 8' }).optional(),
    /** Present only for an evaluation-only campaign, so resuming it as a proposing one is refused. */
    evaluationOnly: s.literal(true).optional(),
  }),
  profile: s.strictObject({ baseDigest: sha256 }),
  proposer: s.strictObject({
    kind: label,
    history: s.custom((value): value is boolean => typeof value === 'boolean').optional(),
    meter: s.custom((value): value is boolean => typeof value === 'boolean').optional(),
    seed: label.optional(), temperature: s.number().nonnegative().optional(),
    model: label.optional(), maxTokens: s.number().int().positive().optional(),
    /** Proposer prompt v2; absent for v1, so manifests recorded before v2 keep their digest and resume as v1. */
    prompt: s.literal('v2').optional(),
  }),
  loop: s.strictObject({ maxRounds: s.number().int().positive(), candidateCount: s.number().int().positive(), tauPar: s.number().int().positive(),
    costBudget: s.number().int().nonnegative().refine(Number.isSafeInteger, { message: 'expected safe token budget' }).optional(),
  }).optional(),
  goal: s.string().optional(),
  markActor: label.optional(),
  gate: s.strictObject({
    version: label, rules: s.array(label).max(8), rho: s.number().nonnegative(),
    r2AuditCoverage: s.enum(['unavailable', 'required']).optional(),
    /** Gate gamma-4 margin; absent for gamma-3 campaigns, so their manifests and digests do not change. */
    kappa: s.number().refine(value => value > 0 && value < 1, { message: 'expected 0 < kappa < 1' }).optional(),
  }),
  exporters: s.array(label).max(8),
})

export type RunManifest = Infer<typeof RunManifestSchema>

/** Canonical SHA-256 of a validated manifest, recorded in reports and preregistration checks. */
export function runManifestDigest(manifest: RunManifest): string {
  return createHash('sha256').update(JSON.stringify(RunManifestSchema.parse(manifest))).digest('hex')
}

/** Only an absent canonical path denotes an uninitialized campaign. */
export async function readRunManifest(path: string): Promise<RunManifest | null> {
  if (!isAbsolute(path)) throw new Error('run-manifest: absolute path required')
  let entry
  try { entry = await lstat(path, { bigint: true }) }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null
    throw error
  }
  if (!entry.isFile() || entry.isSymbolicLink()) throw new Error('run-manifest: expected a regular file')
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const actual = await file.stat({ bigint: true })
    if (!actual.isFile() || actual.dev !== entry.dev || actual.ino !== entry.ino) {
      throw new Error('run-manifest: file identity changed before read')
    }
    return RunManifestSchema.parse(JSON.parse(await file.readFile('utf8')))
  } finally { await file.close() }
}

/** Publish complete bytes under the canonical name once, without replacing another writer. */
export async function writeRunManifest(path: string, manifest: RunManifest): Promise<string> {
  if (!isAbsolute(path)) throw new Error('run-manifest: absolute path required')
  const parsed = RunManifestSchema.parse(manifest)
  const parentPath = dirname(path)
  await mkdir(parentPath, { recursive: true, mode: 0o700 })
  const temporary = `${path}.${randomUUID()}.pending`
  const file = await open(temporary, 'wx', 0o600)
  try {
    try {
      await file.writeFile(`${JSON.stringify(parsed, null, 2)}\n`)
      await file.sync()
    } finally { await file.close() }
    await link(temporary, path)
    if (process.platform !== 'win32') {
      const directory = await open(parentPath, 'r')
      try { await directory.sync() } finally { await directory.close() }
    }
  } finally { await rm(temporary, { force: true }) }
  return runManifestDigest(parsed)
}
