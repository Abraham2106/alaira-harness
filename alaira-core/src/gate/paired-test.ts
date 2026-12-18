/**
 * Exact one-sided paired sign test for the gamma-4 `alpha` option (the exact McNemar test).
 *
 * Why this test: every planned held-in and held-out execution runs once on the baseline and once on the candidate with
 * the same task, repetition and seed, so the outcomes are paired pass/fail data. Concordant pairs say nothing about
 * the difference. Under no effect a discordant pair is equally likely to favour either side, so the improved count is
 * Binomial(discordant, 1/2). The exact tail stays valid at the small task counts a campaign uses, where a normal
 * approximation does not; it needs no randomness; and it is one-sided because R1 only promotes improvements. Without
 * randomisation it is conservative: the chance of accepting a gain with no true effect is at most alpha.
 * `protocol/stats.ts` keeps the two-sided floating-point McNemar for reports; a gate decision needs the one-sided tail
 * compared exactly, and the gate cannot import `protocol`, which depends on it. Pure: no I/O and no clock.
 */

export interface GatePairedOutcomes {
  /** Executions that failed on the baseline and passed on the candidate. */
  readonly improved: number
  /** Executions that passed on the baseline and failed on the candidate. */
  readonly worsened: number
}

/** Largest discordant count whose exact tail is computed; a larger input cannot establish a gain. */
export const MAX_DISCORDANT_PAIRS = 10_000

/** The counts when both are safe naturals within {@link MAX_DISCORDANT_PAIRS}, otherwise undefined. */
export function validatePairedOutcomes(value: unknown): GatePairedOutcomes | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { improved, worsened } = value as Record<string, unknown>
  if (typeof improved !== 'number' || typeof worsened !== 'number') return undefined
  if (!Number.isSafeInteger(improved) || !Number.isSafeInteger(worsened) || improved < 0 || worsened < 0) return undefined
  if (improved + worsened > MAX_DISCORDANT_PAIRS) return undefined
  return { improved, worsened }
}

/** Sum of C(n, k) for k >= at least, exactly. */
function upperTail(n: number, atLeast: number): bigint {
  let term = 1n, sum = 0n
  for (let k = 0; k <= n; k++) {
    if (k >= atLeast) sum += term
    term = term * BigInt(n - k) / BigInt(k + 1)
  }
  return sum
}

/** Exact numerator and power-of-two denominator of a finite positive double. */
function dyadic(value: number): readonly [bigint, bigint] {
  let scaled = value, denominator = 1n
  // Doubling is exact for a double, and an integer is reached within its exponent range.
  while (!Number.isInteger(scaled)) {
    scaled *= 2
    denominator *= 2n
  }
  return [BigInt(scaled), denominator]
}

/** One-sided p-value P(X >= improved), X ~ Binomial(improved + worsened, 1/2), rounded down to 2^-60, for reports. */
export function pairedSignTestPValue(outcomes: GatePairedOutcomes): number {
  const valid = validatePairedOutcomes(outcomes)
  if (valid === undefined) throw new Error('paired-test: invalid outcome counts')
  const n = valid.improved + valid.worsened
  return Number((upperTail(n, valid.improved) << 60n) / (1n << BigInt(n))) / 2 ** 60
}

/**
 * Whether the exact p-value is strictly below alpha, compared as exact rationals so no rounding decides a boundary.
 * Missing or invalid outcomes never establish a gain.
 */
export function pairedSignTestRejects(outcomes: GatePairedOutcomes | undefined, alpha: number): boolean {
  const valid = validatePairedOutcomes(outcomes)
  if (valid === undefined || !Number.isFinite(alpha) || alpha <= 0 || alpha >= 1) return false
  const n = valid.improved + valid.worsened
  const [numerator, denominator] = dyadic(alpha)
  return upperTail(n, valid.improved) * denominator < numerator * (1n << BigInt(n))
}

/** One planned execution's outcome as the trusted host recorded it. */
export interface GateTaskOutcome {
  readonly partition: string
  readonly taskId: string
  readonly taskVersion: string
  readonly repetition: number
  readonly passed: boolean
}

/**
 * Match baseline and candidate executions one to one by partition, task, version and repetition. A duplicate or an
 * unmatched execution on either side makes the pairing unavailable rather than partial.
 */
export function pairTaskOutcomes(
  baseline: readonly GateTaskOutcome[], candidate: readonly GateTaskOutcome[],
): GatePairedOutcomes | undefined {
  const keyOf = (row: GateTaskOutcome) => JSON.stringify([row.partition, row.taskId, row.taskVersion, row.repetition])
  const before = new Map<string, boolean>()
  for (const row of baseline) {
    const key = keyOf(row)
    if (before.has(key) || typeof row.passed !== 'boolean') return undefined
    before.set(key, row.passed)
  }
  if (candidate.length !== before.size) return undefined
  const seen = new Set<string>()
  let improved = 0, worsened = 0
  for (const row of candidate) {
    const key = keyOf(row)
    const passedBefore = before.get(key)
    if (passedBefore === undefined || seen.has(key) || typeof row.passed !== 'boolean') return undefined
    seen.add(key)
    if (!passedBefore && row.passed) improved++
    if (passedBefore && !row.passed) worsened++
  }
  return validatePairedOutcomes({ improved, worsened })
}
