/**
 * Launcher configuration, version 1 (ADR-D4). The only input to the composition root; validated strictly, with
 * self-improvement off by default, telemetry off and no GPU fallback.
 */
import { isAbsolute } from 'node:path'
import { s, type Infer } from '../schema.ts'

/**
 * Replaces `${ALAIRA_ROOT}` (the workspace folder) in every string of a parsed configuration, so versioned files carry
 * no machine path. An unset variable is an error, never an empty path.
 */
export function expandLocalPaths(value: unknown, env: Readonly<Record<string, string | undefined>> = process.env): unknown {
  if (typeof value === 'string') return value.replaceAll('${ALAIRA_ROOT}', () => {
    const root = env.ALAIRA_ROOT
    if (!root) throw new Error('ALAIRA_ROOT is not set: copy .env.example to .env.local in the workspace root')
    return root
  })
  if (Array.isArray(value)) return value.map(entry => expandLocalPaths(entry, env))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, expandLocalPaths(entry, env)]))
}

const label = s.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/@+-]{0,199}$/)
const absolutePath = s.string().refine(value => isAbsolute(value) && !value.includes('\0'), { message: 'expected absolute path' })

export const LauncherConfigSchema = s.strictObject({
  version: s.literal(1),
  campaignId: s.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/),
  /** Must be set to true explicitly to run rounds; anything else only validates and plans. */
  enabled: s.custom((value): value is boolean => typeof value === 'boolean').optional(),
  roots: s.strictObject({ evaluator: absolutePath, proposer: absolutePath }),
  /** `dsh-sdk` runs tasks through the agent runtime; `openrouter` sends them to an external model (user decision 2026-11-27). */
  host: s.discriminatedUnion('kind', ['dsh-sdk', 'openrouter'], [
    s.strictObject({ kind: s.literal('dsh-sdk'), command: absolutePath, args: s.array(s.string()).max(16).optional() }),
    s.strictObject({ kind: s.literal('openrouter'), maxTokens: s.number().int().positive() }),
  ]),
  model: s.strictObject({
    provider: label,
    model: label,
    /**
     * Context window the DSH route declares for the model, in tokens. Omission keeps the historical 1,048,576. Set it
     * to the provider's window so DSH compacts in time; a declared window enters the evaluator's route identity.
     */
    contextWindow: s.number().int().positive().refine(Number.isSafeInteger, { message: 'expected safe context window' }).optional(),
  }),
  gpu: s.strictObject({ vendor: s.literal('nvidia'), allowFallback: s.literal(false), lockPath: absolutePath }),
  loop: s.strictObject({
    maxRounds: s.number().int().positive(),
    candidateCount: s.number().int().positive(),
    tauPar: s.number().int().positive(),
    costBudget: s.number().int().nonnegative().refine(Number.isSafeInteger, { message: 'expected safe token budget' }).optional(),
  }),
  gate: s.strictObject({
    rho: s.number().nonnegative(),
    /**
     * Opt-in gate gamma-4: R1 also accepts a candidate with no pass-rate drop whose stored profile is smaller, or whose
     * complete cost is at most (1 - kappa) times the baseline's; R3 is anchored to the first baseline. Omit for gamma-3.
     */
    kappa: s.number().refine(value => value > 0 && value < 1, { message: 'expected 0 < kappa < 1' }).optional(),
  }),
  events: s.strictObject({ jsonl: s.custom((value): value is boolean => typeof value === 'boolean') }).optional(),
  telemetry: s.strictObject({ enabled: s.literal(false) }).optional(),
  /** Required by `alaira run`: what the campaign evaluates and how candidates are proposed. */
  run: s.strictObject({
    goal: s.string().regex(/^.{1,300}$/),
    /** Omission selects v2 for a new campaign and the recorded protocol when resuming an existing one. */
    outcomeProtocol: s.enum(['v1', 'v2']).optional(),
    catalogDirectory: absolutePath,
    partitionSeed: label,
    repetitions: s.number().int().positive(),
    maxTokens: s.number().int().positive().optional(),
    /** Per-task bound on cumulative metered input tokens; a task past it stops before its next model call and fails. */
    taskTokenBudget: s.number().int().positive().refine(Number.isSafeInteger, { message: 'expected safe token budget' }).optional(),
    harnessProfile: absolutePath,
    baseProfileDirectory: absolutePath,
    identity: s.strictObject({ driverId: label, modelId: label }),
    markActor: label,
    /**
     * Opt-in: evaluate the starting profile on held-in and held-out, journal it and stop (`evaluation_only`) before any
     * proposer is created. Only `true` is accepted, so a campaign has one spelling; omit it for a normal campaign.
     * `proposer` and the loop settings stay required and are recorded in the manifest, but none of them runs: the stop
     * comes after the baseline whatever `maxRounds` says. A cost budget the baseline reaches still stops as `cost_budget`.
     */
    evaluationOnly: s.literal(true).optional(),
    proposer: s.discriminatedUnion('kind', ['scripted', 'openrouter'], [
      s.strictObject({ kind: s.literal('scripted'), patchesFile: absolutePath }),
      s.strictObject({
        kind: s.literal('openrouter'), model: label, maxTokens: s.number().int().positive(),
        temperature: s.number().nonnegative().refine(value => value <= 2, { message: 'temperature exceeds 2' }).optional(),
        history: s.custom((value): value is boolean => typeof value === 'boolean').optional(),
        meter: s.custom((value): value is boolean => typeof value === 'boolean').optional(),
        seed: s.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,199}$/).optional(),
        /**
         * Proposer instruction. v2 lets the model abstain, delete or shorten text, and requires each change to name a
         * failure group or "simplify"; v1 asks for one change. Omission selects v2 for a new campaign and the recorded
         * prompt when resuming one.
         */
        prompt: s.enum(['v1', 'v2']).optional(),
      }),
    ]),
  }).optional(),
})

export type LauncherConfig = Infer<typeof LauncherConfigSchema>

/** Parse configuration text; throws `SchemaError` with every issue, or `SyntaxError` for invalid JSON. */
export function parseLauncherConfig(text: string): LauncherConfig {
  return LauncherConfigSchema.parse(expandLocalPaths(JSON.parse(text)))
}
