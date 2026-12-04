export type DriftSeries = 'canary' | 'live'

export interface DriftPoint {
  readonly date: string
  readonly series: DriftSeries
  readonly passed: number
  /** Denominator includes pass, fail and unknown outcomes. */
  readonly graded: number
  readonly unknown: number
  /** Digest of judge, rubric, suite and series; model/profile are intentionally excluded. */
  readonly contextDigest: string
  /** Report metadata excluded from history matching so canary model/profile drift remains visible. */
  readonly modelDigest?: string
  readonly profileDigest?: string
}

export type DriftAlert = 'drift' | 'unknown-high'
export type DriftStatus = 'insufficient-sample' | 'warming-up' | 'alert' | 'stable'

export interface DriftAssessment {
  readonly status: DriftStatus
  readonly rate: number
  readonly threshold: number | null
  readonly mean: number | null
  readonly standardDeviation: number | null
  readonly historyPoints: number
  readonly unknownHigh: boolean
  readonly alerts: readonly DriftAlert[]
}

const HISTORY_WINDOW = 14
const MIN_GRADED = 10
const UNKNOWN_RATE_THRESHOLD = 0.2

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00.000Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function validatePoint(point: DriftPoint): void {
  if (!isRealDate(point.date)) throw new RangeError('drift-date-invalid')
  if (point.series !== 'canary' && point.series !== 'live') throw new RangeError('drift-series-invalid')
  if (
    !Number.isSafeInteger(point.graded)
    || point.graded < 0
    || !Number.isSafeInteger(point.passed)
    || point.passed < 0
    || point.passed > point.graded
    || !Number.isSafeInteger(point.unknown)
    || point.unknown < 0
    || point.unknown > point.graded - point.passed
  ) {
    throw new RangeError('drift-counts-invalid')
  }
  if (typeof point.contextDigest !== 'string' || point.contextDigest.length === 0) {
    throw new RangeError('drift-context-invalid')
  }
  for (const digest of [point.modelDigest, point.profileDigest]) {
    if (digest !== undefined && (typeof digest !== 'string' || digest.length === 0)) {
      throw new RangeError('drift-metadata-invalid')
    }
  }
}

function sampleDeviation(values: readonly number[], mean: number): number {
  if (values.length < 2) return 0
  const squaredDifferences = values.reduce(
    (total, value) => total + (value - mean) ** 2,
    0,
  )
  return Math.sqrt(squaredDifferences / (values.length - 1))
}

/** Compare a nightly point with its latest 14 valid, earlier points in the same context. */
export function assessDrift(
  history: readonly DriftPoint[],
  point: DriftPoint,
): DriftAssessment {
  validatePoint(point)

  const priorPoints: DriftPoint[] = []
  const dates = new Set<string>()
  for (const sample of history) {
    // Future observations cannot affect a past assessment, including validation.
    if (sample.date >= point.date) continue
    validatePoint(sample)
    if (sample.series !== point.series) continue
    if (dates.has(sample.date)) throw new RangeError('drift-date-duplicate')
    dates.add(sample.date)
    if (sample.contextDigest === point.contextDigest && sample.graded >= MIN_GRADED) {
      priorPoints.push(sample)
    }
  }

  priorPoints.sort((left, right) => left.date.localeCompare(right.date))
  const window = priorPoints.slice(-HISTORY_WINDOW)
  const rate = point.graded === 0 ? 0 : point.passed / point.graded
  const unknownHigh = point.graded > 0 && point.unknown / point.graded > UNKNOWN_RATE_THRESHOLD
  const alerts: DriftAlert[] = []
  if (unknownHigh) alerts.push('unknown-high')

  if (point.graded < MIN_GRADED) {
    return Object.freeze({
      status: 'insufficient-sample',
      rate,
      threshold: null,
      mean: null,
      standardDeviation: null,
      historyPoints: window.length,
      unknownHigh,
      alerts: Object.freeze(alerts),
    })
  }

  if (window.length < HISTORY_WINDOW) {
    return Object.freeze({
      status: 'warming-up',
      rate,
      threshold: null,
      mean: null,
      standardDeviation: null,
      historyPoints: window.length,
      unknownHigh,
      alerts: Object.freeze(alerts),
    })
  }

  const historicalRates = window.map(sample => sample.passed / sample.graded)
  const mean = historicalRates.reduce((sum, value) => sum + value, 0) / HISTORY_WINDOW
  const standardDeviation = sampleDeviation(historicalRates, mean)
  const smoothedMean = (mean * point.graded + 1) / (point.graded + 2)
  const standardError = Math.sqrt(smoothedMean * (1 - smoothedMean) / point.graded)
  const threshold = mean - 2 * Math.max(standardDeviation, standardError)
  const drift = rate < threshold
  if (drift) alerts.push('drift')

  return Object.freeze({
    status: drift ? 'alert' : 'stable',
    rate,
    threshold,
    mean,
    standardDeviation,
    historyPoints: window.length,
    unknownHigh,
    alerts: Object.freeze(alerts),
  })
}
