import type { ExecutionRecord, GroupScore, Interval } from './types.ts'

const DEFAULT_Z = 1.959963984540054

/** Wilson score interval over independent cases, allowing a fractional mean rate. */
export function wilsonInterval(rate: number, cases: number, z = DEFAULT_Z): Interval {
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    throw new RangeError('wilson-rate-out-of-range')
  }
  if (!Number.isSafeInteger(cases) || cases < 0) {
    throw new RangeError('wilson-cases-invalid')
  }
  if (!Number.isFinite(z) || z <= 0) {
    throw new RangeError('wilson-z-invalid')
  }
  if (cases === 0) return Object.freeze({ lower: 0, upper: 1 })

  const zSquared = z * z
  const denominator = 1 + zSquared / cases
  const center = (rate + zSquared / (2 * cases)) / denominator
  const halfWidth = z * Math.sqrt(
    rate * (1 - rate) / cases + zSquared / (4 * cases * cases),
  ) / denominator

  return Object.freeze({
    lower: Math.max(0, center - halfWidth),
    upper: Math.min(1, center + halfWidth),
  })
}

export interface PlannedCase {
  readonly caseKey: string
  readonly repetitions: number
}

/** Mean of per-case pass fractions; absent planned executions count as failures. */
export function scoreGroup(
  records: readonly ExecutionRecord[],
  planned: readonly PlannedCase[],
): GroupScore {
  const byCase = new Map<string, { repetitions: number; passes: number; seen: Set<number> }>()

  for (const item of planned) {
    if (
      !item.caseKey
      || !Number.isSafeInteger(item.repetitions)
      || item.repetitions < 1
      || byCase.has(item.caseKey)
    ) {
      throw new RangeError('score-plan-invalid')
    }
    byCase.set(item.caseKey, {
      repetitions: item.repetitions,
      passes: 0,
      seen: new Set<number>(),
    })
  }

  let executions = 0
  for (const record of records) {
    const caseKey = record.key.taskId + '@' + record.key.taskVersion
    const entry = byCase.get(caseKey)
    if (entry === undefined) {
      throw new RangeError('score-record-outside-plan:' + caseKey)
    }

    const repetition = record.key.repetition
    if (
      !Number.isSafeInteger(repetition)
      || repetition < 1
      || repetition > entry.repetitions
    ) {
      throw new RangeError('score-record-repetition-out-of-plan:' + caseKey)
    }
    if (entry.seen.has(repetition)) {
      throw new RangeError('score-record-duplicate-repetition:' + caseKey)
    }

    entry.seen.add(repetition)
    executions++
    if (record.outcome === 'pass') entry.passes++
  }

  const cases = byCase.size
  const rate = cases === 0
    ? 0
    : [...byCase.values()].reduce(
      (sum, item) => sum + item.passes / item.repetitions,
      0,
    ) / cases

  return Object.freeze({
    cases,
    executions,
    rate,
    interval: wilsonInterval(rate, cases),
  })
}
