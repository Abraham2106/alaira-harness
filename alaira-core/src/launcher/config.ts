/**
 * Launcher configuration, version 1 (ADR-D4). The only input to the composition root; validated strictly, with
 * self-improvement off by default, telemetry off and no GPU fallback.
 */
import { isAbsolute } from 'node:path'
import { s, type Infer } from '../schema.ts'

const label = s.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/@+-]{0,199}$/)
const absolutePath = s.string().refine(value => isAbsolute(value) && !value.includes('\0'), { message: 'expected absolute path' })

export const LauncherConfigSchema = s.strictObject({
  version: s.literal(1),
  campaignId: s.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/),
  /** Must be set to true explicitly to run rounds; anything else only validates and plans. */
  enabled: s.custom((value): value is boolean => typeof value === 'boolean').optional(),
  roots: s.strictObject({ evaluator: absolutePath, proposer: absolutePath }),
  host: s.strictObject({ kind: s.literal('dsh-sdk'), command: absolutePath, args: s.array(s.string()).max(16).optional() }),
  model: s.strictObject({ provider: label, model: label }),
  gpu: s.strictObject({ vendor: s.literal('nvidia'), allowFallback: s.literal(false), lockPath: absolutePath }),
  loop: s.strictObject({
    maxRounds: s.number().int().positive(),
    candidateCount: s.number().int().positive(),
    tauPar: s.number().int().positive(),
  }),
  gate: s.strictObject({ rho: s.number().nonnegative() }),
  events: s.strictObject({ jsonl: s.custom((value): value is boolean => typeof value === 'boolean') }).optional(),
  telemetry: s.strictObject({ enabled: s.literal(false) }).optional(),
  /** Required by `alaira run`: what the campaign evaluates and how candidates are proposed. */
  run: s.strictObject({
    goal: s.string().regex(/^.{1,300}$/),
    catalogDirectory: absolutePath,
    partitionSeed: label,
    repetitions: s.number().int().positive(),
    maxTokens: s.number().int().positive().optional(),
    harnessProfile: absolutePath,
    baseProfileDirectory: absolutePath,
    identity: s.strictObject({ driverId: label, modelId: label }),
    markActor: label,
    proposer: s.strictObject({ kind: s.literal('scripted'), patchesFile: absolutePath }),
  }).optional(),
})

export type LauncherConfig = Infer<typeof LauncherConfigSchema>

/** Parse configuration text; throws `SchemaError` with every issue, or `SyntaxError` for invalid JSON. */
export function parseLauncherConfig(text: string): LauncherConfig {
  return LauncherConfigSchema.parse(JSON.parse(text))
}
