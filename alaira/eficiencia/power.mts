/**
 * Deterministic power and sizing calculator for the R1 gate and for two-arm harness comparisons.
 *
 * Exact binomial math, no sampling. Every pass/fail outcome is an independent Bernoulli draw at a stated base rate. For a
 * fixed task set that is conservative (per-task rates spread around the pooled rate only shrink the variance). It is
 * optimistic about generalizing to unseen tasks; `--icc` approximates that with a Kish design effect when sizing.
 *
 *   node --experimental-transform-types --no-warnings alaira/eficiencia/power.mts alaira/campanas/dsh-api-v1/free-mix-nemotron-r1.json
 *   node --experimental-transform-types --no-warnings alaira/eficiencia/power.mts --tasks 24 --repetitions 10 --base 0.3 --target 0.7
 *
 * Options: --tasks <n[,n...]> (modality bucket sizes, instead of a config), --ratios <in,out,sealed>, --repetitions,
 * --candidates, --rounds, --tau-par, --base, --alpha (one-sided), --power, --effects <d,...> (R1 acceptance),
 * --target <d,...> (sizing), --icc, --json. Flags given with a config override the config's values, except --ratios:
 * the launcher always splits with the default ratios, so --ratios applies to --tasks only.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadTaskCatalog } from '../../alaira-core/src/tasks/catalog.ts'
import { DEFAULT_PARTITION_RATIOS, splitTaskCatalog } from '../../alaira-core/src/tasks/partitions.ts'

export type Ratios = Readonly<{ heldIn: number, heldOut: number, sealed: number }>
export type PartitionName = 'heldIn' | 'heldOut' | 'held' | 'sealed'

/** Largest arm the exact search will consider; 1 point at p = 0.5 needs about 31,000 outcomes per arm. */
export const MAX_OUTCOMES = 100_000

const REPO_ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)))

function assertCount(n: number, label = 'n'): void {
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_OUTCOMES) throw new RangeError(`${label} must be an integer from 0 to ${MAX_OUTCOMES}`)
}

function assertRate(p: number, label = 'rate'): void {
  if (!Number.isFinite(p) || p < 0 || p > 1) throw new RangeError(`${label} must be within [0, 1], got ${p}`)
}

function assertTest(alpha: number, power: number): void {
  // alpha below 1/2 guarantees a positive critical count: P(D >= 0) >= 1/2 under the null by symmetry.
  if (!(alpha > 0 && alpha < 0.5)) throw new RangeError('alpha must be within (0, 0.5)')
  if (!(power > 0 && power < 1)) throw new RangeError('power must be within (0, 1)')
}

/**
 * Probability mass of Binomial(n, p), built by the ratio recurrence from the mode and normalized, so no factorial
 * overflows and the relative error stays near n machine epsilons.
 */
export function binomialPmf(n: number, p: number): Float64Array {
  assertCount(n)
  assertRate(p)
  const pmf = new Float64Array(n + 1)
  if (p === 0 || p === 1) {
    pmf[p === 0 ? 0 : n] = 1
    return pmf
  }
  const odds = p / (1 - p)
  const mode = Math.min(n, Math.floor((n + 1) * p))
  pmf[mode] = 1
  for (let k = mode; k < n; k++) pmf[k + 1] = pmf[k]! * ((n - k) / (k + 1)) * odds
  for (let k = mode; k > 0; k--) pmf[k - 1] = pmf[k]! * (k / (n - k + 1)) / odds
  let total = 0
  for (const value of pmf) total += value
  for (let k = 0; k <= n; k++) pmf[k] = pmf[k]! / total
  return pmf
}

/** Upper tail P(X >= k) for k = 0..n+1, summed from the top so small tails keep their precision. */
export function survival(pmf: Float64Array): Float64Array {
  const tail = new Float64Array(pmf.length + 1)
  for (let k = pmf.length - 1; k >= 0; k--) tail[k] = tail[k + 1]! + pmf[k]!
  return tail
}

function tailAt(tail: Float64Array, k: number): number {
  if (k <= 0) return 1
  if (k >= tail.length) return 0
  return Math.min(1, tail[k]!)
}

/** P(C - B >= k) for independent baseline B (mass given) and candidate C (tail given). */
export function differenceTail(baseline: Float64Array, candidateTail: Float64Array, k: number): number {
  let total = 0
  for (let b = 0; b < baseline.length; b++) total += baseline[b]! * tailAt(candidateTail, b + k)
  return total
}

/**
 * One-sided two-sample threshold test on pass counts: reject "no gain" when C - B >= critical. The critical count is
 * the smallest k whose exact null tail, with both arms at the base rate, is at most alpha.
 */
export function thresholdTest(n: number, base: number, alpha: number): { readonly critical: number, readonly size: number } {
  assertCount(n)
  assertRate(base, 'base')
  if (!(alpha > 0 && alpha < 0.5)) throw new RangeError('alpha must be within (0, 0.5)')
  const pmf = binomialPmf(n, base)
  const tail = survival(pmf)
  let lo = 0, hi = n + 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (differenceTail(pmf, tail, mid) <= alpha) hi = mid
    else lo = mid
  }
  return { critical: hi, size: differenceTail(pmf, tail, hi) }
}

/** Exact power of the threshold test when the candidate's true rate is base + effect. */
export function thresholdPower(n: number, base: number, effect: number, critical: number): number {
  assertRate(base + effect, 'base + effect')
  if (critical > n) return 0
  return differenceTail(binomialPmf(n, base), survival(binomialPmf(n, base + effect)), critical)
}

/** Smallest gain (absolute rate) the threshold test detects with the requested power, or null when none can. */
export function minimalDetectableEffect(n: number, base: number, alpha: number, power: number): number | null {
  assertTest(alpha, power)
  const { critical } = thresholdTest(n, base, alpha)
  if (critical > n) return null
  const baseline = binomialPmf(n, base)
  const powerAt = (effect: number) => differenceTail(baseline, survival(binomialPmf(n, base + effect)), critical)
  let lo = 0, hi = 1 - base
  if (powerAt(hi) < power) return null
  for (let step = 0; step < 50; step++) {
    const mid = (lo + hi) / 2
    if (powerAt(mid) >= power) hi = mid
    else lo = mid
  }
  return hi
}

export interface RequiredOutcomes {
  /** Smallest n from which exact power stays at or above the target for every n up to `checkedThrough`. */
  readonly outcomes: number
  readonly critical: number
  readonly power: number
  /** First n whose exact power reaches the target; some larger n may dip back below it. */
  readonly first: number
  /** Last n the walk evaluated: several sawtooth teeth past `outcomes`. */
  readonly checkedThrough: number
}

/** Below this crossing the walk starts at n = 1, so `first` is the global first n; above it, at 3/4 of the crossing. */
const FULL_WALK_LIMIT = 400

/**
 * Outcomes per arm that the threshold test needs to detect `effect`, or null past {@link MAX_OUTCOMES}. Exact power is
 * a sawtooth in n: it drops each time the critical count steps up, about every 2 sqrt(n) / (z sqrt(2pq)) outcomes, so
 * a plain bisection can land on a tooth that later dips. Doubling and bisection find one crossing; a linear walk from
 * below it then reports the first n reaching the target and the stable n after which it stays there for at least
 * 8 sqrt(n) + 20 more outcomes (several teeth; the dips shrink as n grows). Starting the walk at 3/4 of a large
 * crossing is safe because the normal envelope there is near power 0.69 for an 0.8 target, far beyond a tooth's depth.
 */
export function requiredOutcomes(base: number, effect: number, alpha: number, power: number): RequiredOutcomes | null {
  assertTest(alpha, power)
  if (!(effect > 0)) throw new RangeError('target effect must be positive')
  assertRate(base + effect, 'base + target')
  const reaches = (n: number) => thresholdPower(n, base, effect, thresholdTest(n, base, alpha).critical) >= power
  let low = 0, high = 1
  while (!reaches(high)) {
    if (high >= MAX_OUTCOMES) return null
    low = high
    high = Math.min(MAX_OUTCOMES, high * 2)
  }
  while (high - low > 1) {
    const mid = (low + high) >> 1
    if (reaches(mid)) high = mid
    else low = mid
  }
  const start = high <= FULL_WALK_LIMIT ? 1 : Math.floor(high * 0.75)
  let { critical } = thresholdTest(start, base, alpha)
  let first: number | undefined, stable: Omit<RequiredOutcomes, 'first' | 'checkedThrough'> | undefined
  for (let n = start; n <= MAX_OUTCOMES; n++) {
    const pmf = binomialPmf(n, base), tail = survival(pmf)
    // The critical count never decreases with n: the null difference only spreads.
    while (differenceTail(pmf, tail, critical) > alpha) critical++
    const value = critical > n ? 0 : differenceTail(pmf, survival(binomialPmf(n, base + effect)), critical)
    if (value >= power) {
      first ??= n
      stable ??= { outcomes: n, critical, power: value }
    }
    else stable = undefined
    if (stable !== undefined && n >= high && n - stable.outcomes >= Math.ceil(8 * Math.sqrt(stable.outcomes)) + 20) {
      return { ...stable, first: first!, checkedThrough: n }
    }
  }
  return null
}

/**
 * Probability that the production R1 accepts: candidate held-in and held-out pass counts both at least the baseline's,
 * one strictly higher. Baseline at `base`, candidate at `base + effect`, all four counts independent. With several
 * candidates per round all are gated against one baseline measurement, so the round promotes when any one passes.
 */
export function r1Acceptance(heldIn: number, heldOut: number, base: number, effect: number, candidates = 1): { readonly perCandidate: number, readonly perRound: number } {
  assertRate(base, 'base')
  assertRate(base + effect, 'base + effect')
  if (!Number.isSafeInteger(candidates) || candidates < 1) throw new RangeError('candidates must be a positive integer')
  const parts = [heldIn, heldOut].map((n) => {
    const baseline = binomialPmf(n, base), candidate = binomialPmf(n, base + effect), tail = survival(candidate)
    let atLeast = 0, equal = 0
    for (let b = 0; b <= n; b++) {
      atLeast += baseline[b]! * tailAt(tail, b)
      equal += baseline[b]! * candidate[b]!
    }
    return { baseline, candidate, tail, atLeast, equal }
  })
  const [inside, outside] = parts as [typeof parts[number], typeof parts[number]]
  const perCandidate = inside.atLeast * outside.atLeast - inside.equal * outside.equal
  if (candidates === 1) return { perCandidate, perRound: perCandidate }
  let perRound = 0
  for (let bi = 0; bi <= heldIn; bi++) {
    const wi = inside.baseline[bi]!
    if (wi === 0) continue
    for (let bo = 0; bo <= heldOut; bo++) {
      const weight = wi * outside.baseline[bo]!
      if (weight === 0) continue
      const accept = tailAt(inside.tail, bi) * tailAt(outside.tail, bo) - inside.candidate[bi]! * outside.candidate[bo]!
      perRound += weight * (1 - (1 - accept) ** candidates)
    }
  }
  return { perCandidate, perRound }
}

/**
 * Chance of at least one promotion in a campaign whose rounds each promote with the same probability. With none, every
 * round is empty, and the loop stops after `tauPar` consecutive empty rounds or at `maxRounds`.
 */
export function campaignPromotion(perRound: number, maxRounds: number, tauPar: number): number {
  return 1 - (1 - perRound) ** Math.min(maxRounds, tauPar)
}

function normalizeRatios(ratios: Ratios): Ratios {
  const values = [ratios.heldIn, ratios.heldOut, ratios.sealed]
  const sum = values.reduce((total, value) => total + value, 0)
  if (!values.every(value => Number.isFinite(value) && value >= 0) || !(sum > 0)) throw new RangeError('ratios must be non-negative with a positive sum')
  return { heldIn: ratios.heldIn / sum, heldOut: ratios.heldOut / sum, sealed: ratios.sealed / sum }
}

/** Same largest-remainder allocation as `allocateCounts` in alaira-core/src/tasks/partitions.ts, which is not exported. */
export function allocateCounts(total: number, ratios: Ratios): readonly [number, number, number] {
  if (total === 0) return [0, 0, 0]
  const raw = [ratios.heldIn, ratios.heldOut, ratios.sealed].map(weight => total * weight)
  const counts = raw.map(value => Math.floor(value))
  let remaining = total - counts.reduce((sum, value) => sum + value, 0)
  const order = raw
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index)
  for (const { index } of order) {
    if (remaining === 0) break
    counts[index] = counts[index]! + 1
    remaining--
  }
  return [counts[0]!, counts[1]!, counts[2]!]
}

/** Partition sizes for a catalog whose modality buckets are split independently, as `splitTaskCatalog` does. */
export function partitionCounts(buckets: readonly number[], ratios: Ratios): { readonly heldIn: number, readonly heldOut: number, readonly sealed: number } {
  const normalized = normalizeRatios(ratios)
  let heldIn = 0, heldOut = 0, sealed = 0
  for (const size of buckets) {
    if (!Number.isSafeInteger(size) || size < 0) throw new RangeError('bucket sizes must be non-negative integers')
    const [a, b, c] = allocateCounts(size, normalized)
    heldIn += a
    heldOut += b
    sealed += c
  }
  return { heldIn, heldOut, sealed }
}

export interface PowerPlan {
  readonly label: string
  readonly source?: { readonly config: string, readonly catalogDirectory: string, readonly catalogHash: string, readonly seed: string }
  readonly buckets: readonly number[]
  readonly ratios: Ratios
  readonly repetitions: number
  readonly candidates: number
  readonly maxRounds: number
  readonly tauPar: number
  readonly tasks: { readonly heldIn: number, readonly heldOut: number, readonly sealed: number }
}

export interface PlanOverrides {
  readonly repetitions?: number
  readonly candidates?: number
  readonly maxRounds?: number
  readonly tauPar?: number
}

function positiveInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new RangeError(`${label} must be a positive integer`)
  return value
}

/**
 * Plan for a launcher config. Reads only the fields that size the evaluation and splits the catalog with the core's own
 * loader and splitter (default ratios, as the launcher does), so the counts match a real run.
 */
export function planFromConfig(path: string, overrides: PlanOverrides = {}, root = process.env.ALAIRA_ROOT ?? REPO_ROOT): PowerPlan {
  const config = JSON.parse(readFileSync(path, 'utf8')) as { campaignId?: unknown, loop?: Record<string, unknown>, run?: Record<string, unknown> }
  const run = config.run, loop = config.loop
  if (run === undefined || loop === undefined) throw new Error(`${path}: needs run and loop sections`)
  if (typeof run.catalogDirectory !== 'string' || typeof run.partitionSeed !== 'string') throw new Error(`${path}: run.catalogDirectory and run.partitionSeed are required`)
  const catalogDirectory = run.catalogDirectory.replaceAll('${ALAIRA_ROOT}', root)
  const catalog = loadTaskCatalog(catalogDirectory)
  const split = splitTaskCatalog(catalog, { seed: run.partitionSeed })
  const buckets = new Map<string, number>()
  for (const task of catalog.list()) buckets.set(task.manifest.modality, (buckets.get(task.manifest.modality) ?? 0) + 1)
  return {
    label: typeof config.campaignId === 'string' ? config.campaignId : path,
    // The unexpanded path keeps machine paths out of printed and JSON reports.
    source: { config: path, catalogDirectory: run.catalogDirectory, catalogHash: catalog.hash, seed: run.partitionSeed },
    buckets: [...buckets.keys()].sort().map(key => buckets.get(key)!),
    ratios: split.ratios,
    repetitions: overrides.repetitions ?? positiveInteger(run.repetitions, 'run.repetitions'),
    candidates: overrides.candidates ?? positiveInteger(loop.candidateCount, 'loop.candidateCount'),
    maxRounds: overrides.maxRounds ?? positiveInteger(loop.maxRounds, 'loop.maxRounds'),
    tauPar: overrides.tauPar ?? positiveInteger(loop.tauPar, 'loop.tauPar'),
    tasks: { heldIn: split.heldIn.tasks.length, heldOut: split.heldOut.tasks.length, sealed: split.sealed.tasks.length },
  }
}

/** Plan from catalog bucket sizes, ratios and repetitions, without reading a catalog. */
export function planFromSizes(buckets: readonly number[], repetitions: number, options: PlanOverrides & { readonly ratios?: Ratios } = {}): PowerPlan {
  const ratios = normalizeRatios(options.ratios ?? DEFAULT_PARTITION_RATIOS)
  return {
    label: `${buckets.reduce((sum, size) => sum + size, 0)} tasks`,
    buckets: [...buckets],
    ratios,
    repetitions: positiveInteger(repetitions, 'repetitions'),
    candidates: options.candidates ?? 1,
    maxRounds: options.maxRounds ?? 1,
    tauPar: options.tauPar ?? 1,
    tasks: partitionCounts(buckets, ratios),
  }
}

export interface PowerOptions {
  readonly base: number
  readonly alpha: number
  readonly power: number
  /** Effects for the R1 acceptance table; 0 is always included. */
  readonly effects: readonly number[]
  /** Positive effects to size for. */
  readonly targets: readonly number[]
  /** Intra-task correlation for the Kish design effect 1 + (r - 1) * icc; 0 keeps every outcome independent. */
  readonly icc: number
}

export const DEFAULT_OPTIONS: PowerOptions = Object.freeze({ base: 0.5, alpha: 0.05, power: 0.8, effects: [0.05, -0.05], targets: [0.05], icc: 0 })

export interface PartitionRow {
  readonly name: PartitionName
  readonly tasks: number
  readonly outcomes: number
  /** False for sealed: the launcher evaluates held-in and held-out only. */
  readonly evaluated: boolean
  readonly critical: number
  readonly size: number
  readonly mde: number | null
}

export interface SizingRow {
  readonly name: PartitionName
  readonly tasks: number
  /** Repetitions needed with the current task count; null when no repetition count reaches it (icc > 0). */
  readonly repetitionsNeeded: number | null
  /** Tasks needed in this partition at the current repetitions. */
  readonly tasksNeeded: number
  /** Smallest single-modality catalog whose split gives this partition that many tasks. */
  readonly catalogNeeded: number | null
}

export interface PowerReport {
  readonly plan: PowerPlan
  readonly options: PowerOptions
  readonly partitions: readonly PartitionRow[]
  readonly r1: readonly { readonly effect: number, readonly perCandidate: number, readonly perRound: number, readonly perCampaign: number }[]
  readonly sizing: readonly {
    readonly target: number
    /** Effective independent outcomes per arm the exact test needs (stable crossing). */
    readonly outcomes: number | null
    /** First n reaching the target power; a few n above it dip below. */
    readonly first: number | null
    /** Power stays at or above the target from `outcomes` through this n. */
    readonly checkedThrough: number | null
    readonly critical: number | null
    readonly power: number | null
    readonly rows: readonly SizingRow[]
  }[]
}

function ceilCount(value: number): number {
  return Math.ceil(value - 1e-9)
}

function catalogNeeded(name: PartitionName, tasks: number, ratios: Ratios): number | null {
  const pick = (total: number) => {
    const [heldIn, heldOut, sealed] = allocateCounts(total, ratios)
    return name === 'heldIn' ? heldIn : name === 'heldOut' ? heldOut : name === 'sealed' ? sealed : heldIn + heldOut
  }
  const share = name === 'heldIn' ? ratios.heldIn : name === 'heldOut' ? ratios.heldOut : name === 'sealed' ? ratios.sealed : ratios.heldIn + ratios.heldOut
  if (!(share > 0)) return null
  for (let total = tasks; total <= ceilCount(tasks / share) + 3; total++) if (pick(total) >= tasks) return total
  return null
}

/** Compute the full report for one plan. */
export function analyze(plan: PowerPlan, options: PowerOptions = DEFAULT_OPTIONS): PowerReport {
  assertRate(options.base, 'base')
  assertTest(options.alpha, options.power)
  if (!(options.icc >= 0 && options.icc < 1)) throw new RangeError('icc must be within [0, 1)')
  const r = plan.repetitions
  const groups: readonly [PartitionName, number, boolean][] = [
    ['heldIn', plan.tasks.heldIn, true],
    ['heldOut', plan.tasks.heldOut, true],
    ['held', plan.tasks.heldIn + plan.tasks.heldOut, true],
    ['sealed', plan.tasks.sealed, false],
  ]
  const partitions = groups.map(([name, tasks, evaluated]): PartitionRow => {
    const outcomes = tasks * r
    const { critical, size } = thresholdTest(outcomes, options.base, options.alpha)
    return { name, tasks, outcomes, evaluated, critical, size, mde: minimalDetectableEffect(outcomes, options.base, options.alpha, options.power) }
  })
  const effects = [0, ...options.effects.filter(effect => effect !== 0)]
  const r1 = effects.map((effect) => {
    const { perCandidate, perRound } = r1Acceptance(plan.tasks.heldIn * r, plan.tasks.heldOut * r, options.base, effect, plan.candidates)
    return { effect, perCandidate, perRound, perCampaign: campaignPromotion(perRound, plan.maxRounds, plan.tauPar) }
  })
  const icc = options.icc
  const sizing = options.targets.map((target) => {
    const needed = requiredOutcomes(options.base, target, options.alpha, options.power)
    if (needed === null) return { target, outcomes: null, first: null, checkedThrough: null, critical: null, power: null, rows: [] }
    const n = needed.outcomes
    const rows = groups.filter(([name]) => name !== 'sealed').map(([name, tasks]): SizingRow => {
      // Kish: T tasks x r repetitions carry T * r / (1 + (r - 1) * icc) independent outcomes.
      const repetitionsNeeded = icc === 0 ? (tasks === 0 ? null : ceilCount(n / tasks))
        : tasks > n * icc ? Math.max(1, ceilCount(n * (1 - icc) / (tasks - n * icc))) : null
      const tasksNeeded = ceilCount(n * (1 + (r - 1) * icc) / r)
      return { name, tasks, repetitionsNeeded, tasksNeeded, catalogNeeded: catalogNeeded(name, tasksNeeded, plan.ratios) }
    })
    return { target, outcomes: n, first: needed.first, checkedThrough: needed.checkedThrough, critical: needed.critical, power: needed.power, rows }
  })
  return { plan, options, partitions, r1, sizing }
}

const points = (value: number | null) => value === null ? 'none' : `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)}`
const prob = (value: number) => value.toFixed(3)
const pad = (value: string | number, width: number) => String(value).padStart(width)

/** Human-readable report. */
export function formatReport(report: PowerReport): string {
  const { plan, options } = report
  const lines: string[] = []
  lines.push(`== ${plan.label}`)
  if (plan.source) lines.push(`catalog ${plan.source.catalogDirectory} (hash ${plan.source.catalogHash.slice(0, 12)}), seed ${plan.source.seed}`)
  const total = plan.buckets.reduce((sum, size) => sum + size, 0)
  lines.push(`tasks ${total} (modality buckets ${plan.buckets.join('+')}), ratios ${plan.ratios.heldIn.toFixed(3)}/${plan.ratios.heldOut.toFixed(3)}/${plan.ratios.sealed.toFixed(3)}: heldIn ${plan.tasks.heldIn}, heldOut ${plan.tasks.heldOut}, sealed ${plan.tasks.sealed}`)
  lines.push(`repetitions ${plan.repetitions}, candidates/round ${plan.candidates}, maxRounds ${plan.maxRounds}, tauPar ${plan.tauPar}`)
  lines.push(`assumptions: iid Bernoulli outcomes, base rate ${options.base}, one-sided alpha ${options.alpha}, power ${options.power}${options.icc > 0 ? `, icc ${options.icc} (sizing only)` : ''}`)
  lines.push('')
  lines.push('Per partition, two arms of n outcomes each (threshold test: gain when C - B >= k):')
  lines.push('partition   tasks       n      k   size   MDE(pts)')
  for (const row of report.partitions) {
    lines.push(`${row.name.padEnd(9)} ${pad(row.tasks, 7)} ${pad(row.outcomes, 7)} ${pad(row.critical > row.outcomes ? '-' : row.critical, 6)} ${row.size.toFixed(4)} ${pad(points(row.mde), 9)}${row.evaluated ? '' : '   (not evaluated by the launcher)'}`)
  }
  lines.push('`held` pools held-in and held-out: the comparison a fixed-profile arm (no proposer) can make.')
  lines.push('')
  lines.push(`Current R1 (no drop on both partitions, one strict gain), n = ${plan.tasks.heldIn * plan.repetitions} / ${plan.tasks.heldOut * plan.repetitions}:`)
  lines.push('effect(pts)  P(accept)/candidate  P(promote)/round  P(>=1 promotion)/campaign')
  for (const row of report.r1) {
    lines.push(`${pad(points(row.effect), 11)} ${pad(prob(row.perCandidate), 20)} ${pad(prob(row.perRound), 17)} ${pad(prob(row.perCampaign), 26)}`)
  }
  lines.push('Under any null with exchangeable baseline and candidate, R1 accepts with probability at most 1/3, and')
  lines.push('tends to 1/4 as n grows: it has no margin, so more outcomes never bring it near alpha. R2-R5 can only lower these.')
  for (const sizing of report.sizing) {
    lines.push('')
    if (sizing.outcomes === null) {
      lines.push(`Target ${points(sizing.target)} pts: not reachable within ${MAX_OUTCOMES} outcomes per arm`)
      continue
    }
    lines.push(`Target ${points(sizing.target)} pts from ${options.base}: ${sizing.outcomes} independent outcomes per arm (k = ${sizing.critical}, exact power ${prob(sizing.power!)}; first reached at ${sizing.first}, stable through ${sizing.checkedThrough})`)
    lines.push('partition   tasks   reps needed (current tasks)   tasks needed (current reps)   catalog size needed')
    for (const row of sizing.rows) {
      lines.push(`${row.name.padEnd(9)} ${pad(row.tasks, 7)} ${pad(row.repetitionsNeeded ?? 'none', 29)} ${pad(row.tasksNeeded, 29)} ${pad(row.catalogNeeded ?? 'none', 21)}`)
    }
  }
  return lines.join('\n')
}

function numberList(value: string, label: string): number[] {
  const values = value.split(',').map(entry => Number(entry.trim()))
  if (values.length === 0 || values.some(entry => !Number.isFinite(entry))) throw new RangeError(`${label} expects comma-separated numbers`)
  return values
}

export interface CliInput {
  readonly configs: readonly string[]
  readonly buckets?: readonly number[]
  readonly ratios?: Ratios
  readonly overrides: PlanOverrides
  readonly options: PowerOptions
  readonly json: boolean
}

/** Parse command-line arguments; positional arguments are launcher config paths. */
export function parseCli(argv: readonly string[]): CliInput {
  const configs: string[] = []
  let buckets: number[] | undefined, ratios: Ratios | undefined, json = false
  const overrides: { repetitions?: number, candidates?: number, maxRounds?: number, tauPar?: number } = {}
  const options: { -readonly [K in keyof PowerOptions]: PowerOptions[K] } = { ...DEFAULT_OPTIONS }
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index]!
    if (!flag.startsWith('--')) {
      configs.push(flag)
      continue
    }
    if (flag === '--json') {
      json = true
      continue
    }
    const value = argv[++index]
    if (value === undefined) throw new RangeError(`${flag} needs a value`)
    const integer = () => positiveInteger(Number(value), flag)
    switch (flag) {
      case '--tasks': buckets = numberList(value, flag); break
      case '--ratios': {
        const [heldIn, heldOut, sealed] = numberList(value, flag)
        if (sealed === undefined) throw new RangeError('--ratios expects three numbers')
        ratios = { heldIn: heldIn!, heldOut: heldOut!, sealed }
        break
      }
      case '--repetitions': overrides.repetitions = integer(); break
      case '--candidates': overrides.candidates = integer(); break
      case '--rounds': overrides.maxRounds = integer(); break
      case '--tau-par': overrides.tauPar = integer(); break
      case '--base': options.base = Number(value); break
      case '--alpha': options.alpha = Number(value); break
      case '--power': options.power = Number(value); break
      case '--effects': options.effects = numberList(value, flag); break
      case '--target': options.targets = numberList(value, flag); break
      case '--icc': options.icc = Number(value); break
      default: throw new RangeError(`unknown option ${flag}`)
    }
  }
  if (configs.length === 0 && buckets === undefined) throw new RangeError('give a launcher config path or --tasks')
  if (configs.length === 0 && overrides.repetitions === undefined) throw new RangeError('--tasks needs --repetitions')
  return { configs, ...(buckets === undefined ? {} : { buckets }), ...(ratios === undefined ? {} : { ratios }), overrides, options, json }
}

/** Build every requested report. */
export function run(input: CliInput): PowerReport[] {
  const plans = input.configs.map(path => planFromConfig(path, input.overrides))
  if (input.buckets !== undefined) {
    plans.push(planFromSizes(input.buckets, input.overrides.repetitions!, { ...input.overrides, ...(input.ratios === undefined ? {} : { ratios: input.ratios }) }))
  }
  return plans.map(plan => analyze(plan, input.options))
}

if (import.meta.main) {
  try {
    const input = parseCli(process.argv.slice(2))
    const reports = run(input)
    console.log(input.json ? JSON.stringify(reports, null, 2) : reports.map(formatReport).join('\n\n'))
  }
  catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
