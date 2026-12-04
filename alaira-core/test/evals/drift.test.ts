import { expect, it } from '../harness.ts'
import { assessDrift, type DriftPoint } from '../../src/evals/drift.ts'

const historyRates = [0.8, 0.85, 0.75, 0.8, 0.9, 0.8, 0.85, 0.8, 0.75, 0.8, 0.85, 0.8, 0.8, 0.85]

function point(
  date: string,
  passed: number,
  options: Partial<Pick<DriftPoint, 'graded' | 'unknown' | 'series' | 'contextDigest' | 'modelDigest' | 'profileDigest'>> = {},
): DriftPoint {
  return {
    date,
    series: options.series ?? 'canary',
    passed,
    graded: options.graded ?? 20,
    unknown: options.unknown ?? 0,
    contextDigest: options.contextDigest ?? 'judge-rubric-suite-canary',
    ...(options.modelDigest === undefined ? {} : { modelDigest: options.modelDigest }),
    ...(options.profileDigest === undefined ? {} : { profileDigest: options.profileDigest }),
  }
}

function history(
  rates: readonly number[] = historyRates,
  options: { readonly contextDigest?: string; readonly startDay?: number } = {},
): DriftPoint[] {
  return rates.map((rate, index) => point(
    '2026-01-' + String((options.startDay ?? 1) + index).padStart(2, '0'),
    rate * 20,
    options.contextDigest === undefined ? {} : { contextDigest: options.contextDigest },
  ))
}

it('matches the documented threshold and 13/20, 12/20 outcomes', () => {
  const baseline = history()
  const context = baseline[0]?.contextDigest
  if (context === undefined) throw new Error('test history is empty')

  const thirteen = assessDrift(baseline, point('2026-01-15', 13, { contextDigest: context }))
  const twelve = assessDrift(baseline, point('2026-01-15', 12, { contextDigest: context }))

  expect(thirteen.threshold).toBeCloseTo(0.630782, 6)
  expect(thirteen.status).toBe('stable')
  expect(thirteen.alerts).toEqual([])
  expect(twelve.status).toBe('alert')
  expect(twelve.alerts).toEqual(['drift'])
})

it('requires at least 14 prior valid nights for a baseline', () => {
  const baseline = history()
  const context = baseline[0]?.contextDigest
  if (context === undefined) throw new Error('test history is empty')

  const result = assessDrift(
    baseline.slice(1),
    point('2026-01-15', 19, { contextDigest: context }),
  )

  expect(result.status).toBe('warming-up')
  expect(result.historyPoints).toBe(13)
  expect(result.threshold).toBe(null)
})

it('reports insufficient sample below 10 graded outcomes', () => {
  const result = assessDrift(
    history(),
    point('2026-01-15', 8, { graded: 9, contextDigest: 'judge-rubric-suite-canary' }),
  )

  expect(result.status).toBe('insufficient-sample')
  expect(result.rate).toBeCloseTo(8 / 9)
  expect(result.threshold).toBe(null)
})

it('keeps perfect history stable after smoothing the variance estimate', () => {
  const perfectHistory = history(Array.from({ length: 14 }, () => 1))
  const result = assessDrift(
    perfectHistory,
    point('2026-01-15', 19, { contextDigest: 'judge-rubric-suite-canary' }),
  )

  expect(result.status).toBe('stable')
  expect(result.mean).toBe(1)
  expect(result.standardDeviation).toBe(0)
  expect(result.threshold).toBeGreaterThan(0.9)
})

it('sorts history by date and uses only the latest 14 matching nights', () => {
  const older = history(Array.from({ length: 14 }, () => 0), { startDay: 1 })
  const latest = history(historyRates, { startDay: 15 })
  const reverseOrdered = [...older, ...latest].reverse()
  const result = assessDrift(
    reverseOrdered,
    point('2026-01-29', 13, { contextDigest: 'judge-rubric-suite-canary' }),
  )

  expect(result.historyPoints).toBe(14)
  expect(result.mean).toBeCloseTo(0.814285714, 8)
  expect(result.threshold).toBeCloseTo(0.630782, 6)
})

it('rejects duplicate dates among prior points in one series', () => {
  const baseline = history()
  const context = baseline[0]?.contextDigest
  if (context === undefined) throw new Error('test history is empty')
  const duplicate = { ...baseline[0]!, contextDigest: 'a-different-context' }

  expect(() => assessDrift(
    [...baseline, duplicate],
    point('2026-01-15', 19, { contextDigest: context }),
  )).toThrow('drift-date-duplicate')
})

it('resets the baseline when the judge context changes', () => {
  const oldJudgeHistory = history(historyRates, { contextDigest: 'old-judge-suite-canary' })
  const result = assessDrift(
    oldJudgeHistory,
    point('2026-01-15', 12, { contextDigest: 'new-judge-suite-canary' }),
  )

  expect(result.status).toBe('warming-up')
  expect(result.historyPoints).toBe(0)
})

it('keeps canary history across model changes outside the context digest', () => {
  const priorRuns = history().map((sample) => ({ ...sample, modelDigest: 'model-before', profileDigest: 'profile-before' }))
  const context = priorRuns[0]?.contextDigest
  if (context === undefined) throw new Error('test history is empty')

  // Model/profile identity is deliberately not part of the drift context digest.
  const result = assessDrift(
    priorRuns,
    point('2026-01-15', 13, {
      contextDigest: context,
      series: 'canary',
      modelDigest: 'model-after',
      profileDigest: 'profile-after',
    }),
  )

  expect(result.status).toBe('stable')
  expect(result.historyPoints).toBe(14)
})

it('signals a high unknown fraction while the series is warming up', () => {
  const result = assessDrift(
    history().slice(0, 8),
    point('2026-01-15', 6, { graded: 10, unknown: 3 }),
  )

  expect(result.status).toBe('warming-up')
  expect(result.unknownHigh).toBe(true)
  expect(result.alerts).toEqual(['unknown-high'])
})

it('ignores points later than the assessed date', () => {
  const baseline = history()
  const context = baseline[0]?.contextDigest
  if (context === undefined) throw new Error('test history is empty')
  const later = point('2026-01-16', 0, { contextDigest: context })

  const result = assessDrift(
    [...baseline, later],
    point('2026-01-15', 13, { contextDigest: context }),
  )

  expect(result.status).toBe('stable')
  expect(result.historyPoints).toBe(14)
})

it('rejects malformed dates, counts, and contexts in prior samples', () => {
  const baseline = history()
  const valid = baseline[0]
  if (valid === undefined) throw new Error('test history is empty')
  const malformedSamples = [
    { ...valid, date: '2026-01-00' },
    { ...valid, graded: 10.5 },
    { ...valid, passed: 21 },
    { ...valid, passed: 20, unknown: 1 },
    { ...valid, contextDigest: '' },
  ]

  for (const malformed of malformedSamples) {
    expect(() => assessDrift(
      [malformed as DriftPoint],
      point('2026-01-15', 19),
    )).toThrow()
  }
})
