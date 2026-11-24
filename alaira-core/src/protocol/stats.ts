/** Paired statistics (Section VIII.E; Miller 2024 arXiv:2411.00640). */

export interface PairedTaskOutcome {
  readonly taskId: string
  readonly baseline: 0 | 1
  readonly treatment: 0 | 1
}

export function pairedTaskDifferences(outcomes: readonly PairedTaskOutcome[]): readonly number[] {
  return Object.freeze(outcomes.map(row => row.treatment - row.baseline))
}

export interface BootstrapCiOptions {
  readonly seed: string
  readonly resamples: number
  /** Two-sided tail mass; default 0.05 → 95% interval. */
  readonly alpha?: number
}

export interface BootstrapConfidenceInterval {
  readonly mean: number
  readonly lower: number
  readonly upper: number
  readonly resamples: number
}

function hashSeed(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(state: number): () => number {
  let t = state
  return () => {
    t += 0x6D2B79F5
    let r = Math.imul(t ^ (t >>> 15), t | 1)
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

/** Read a bounded index; out-of-range access is a programming error, never a statistic. */
function at(values: readonly number[], index: number): number {
  const value = values[index]
  if (value === undefined) throw new RangeError('stats: index out of range')
  return value
}

function percentile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0
  const index = (sorted.length - 1) * q
  const lower = Math.floor(index)
  const upper = Math.ceil(index)
  if (lower === upper) return at(sorted, lower)
  const weight = index - lower
  return at(sorted, lower) * (1 - weight) + at(sorted, upper) * weight
}

/** Deterministic seeded percentile bootstrap on paired task-level differences. */
export function pairedBootstrapConfidenceInterval(
  differences: readonly number[],
  options: BootstrapCiOptions,
): BootstrapConfidenceInterval {
  const alpha = options.alpha ?? 0.05
  if (differences.length === 0) {
    return Object.freeze({ mean: 0, lower: 0, upper: 0, resamples: options.resamples })
  }
  if (options.resamples <= 0) throw new Error('bootstrap-invalid-resamples')
  const rng = mulberry32(hashSeed(options.seed))
  const n = differences.length
  const sampleMeans: number[] = []
  for (let b = 0; b < options.resamples; b++) {
    const draw: number[] = []
    for (let i = 0; i < n; i++) {
      const index = Math.floor(rng() * n)
      draw.push(at(differences, index))
    }
    sampleMeans.push(mean(draw))
  }
  sampleMeans.sort((a, b) => a - b)
  const lowerQ = alpha / 2
  const upperQ = 1 - alpha / 2
  return Object.freeze({
    mean: mean(differences),
    lower: percentile(sampleMeans, lowerQ),
    upper: percentile(sampleMeans, upperQ),
    resamples: options.resamples,
  })
}

export interface McNemarResult {
  readonly b: number
  readonly c: number
  readonly discordant: number
  readonly pValue: number
}

function binomialPmf(n: number, k: number, p: number): number {
  if (k < 0 || k > n) return 0
  let coeff = 1
  for (let i = 1; i <= k; i++) {
    coeff = (coeff * (n - (k - i))) / i
  }
  return coeff * p ** k * (1 - p) ** (n - k)
}

function binomialCdf(n: number, k: number, p: number): number {
  let acc = 0
  for (let i = 0; i <= k; i++) acc += binomialPmf(n, i, p)
  return acc
}

/**
 * Exact two-sided McNemar test on discordant pairs:
 * $b$ = baseline fail / treatment pass; $c$ = baseline pass / treatment fail.
 */
export function exactMcNemarTest(outcomes: readonly PairedTaskOutcome[]): McNemarResult {
  let b = 0
  let c = 0
  for (const row of outcomes) {
    if (row.baseline === 0 && row.treatment === 1) b++
    if (row.baseline === 1 && row.treatment === 0) c++
  }
  const discordant = b + c
  if (discordant === 0) {
    return Object.freeze({ b, c, discordant, pValue: 1 })
  }
  const tail = Math.min(b, c)
  const lower = binomialCdf(discordant, tail, 0.5)
  const upper = 1 - binomialCdf(discordant, tail - 1, 0.5)
  const pValue = Math.min(1, 2 * Math.min(lower, upper))
  return Object.freeze({ b, c, discordant, pValue })
}

export interface HolmAdjustmentResult {
  readonly adjusted: readonly number[]
  readonly order: readonly number[]
}

/** Holm–Bonferroni step-down adjusted p-values in the original comparison order. */
export function holmBonferroniStepDown(pValues: readonly number[]): HolmAdjustmentResult {
  const m = pValues.length
  if (m === 0) return Object.freeze({ adjusted: Object.freeze([]), order: Object.freeze([]) })
  const order = pValues
    .map((p, index) => ({ p, index }))
    .sort((left, right) => left.p - right.p || left.index - right.index)
    .map(entry => entry.index)
  const sorted = order.map(index => at(pValues, index))
  const stepDown: number[] = []
  let runningMax = 0
  for (let rank = 0; rank < m; rank++) {
    const factor = m - rank
    const adjusted = Math.min(1, at(sorted, rank) * factor)
    runningMax = Math.max(runningMax, adjusted)
    stepDown.push(runningMax)
  }
  const adjusted = new Array<number>(m)
  for (const [rank, index] of order.entries()) {
    adjusted[index] = at(stepDown, rank)
  }
  return Object.freeze({
    adjusted: Object.freeze(adjusted),
    order: Object.freeze(order),
  })
}
