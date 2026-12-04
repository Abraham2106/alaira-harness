import { s } from '../schema.ts'
import { deepFreeze } from '../util.ts'
import { wilsonInterval } from './stats.ts'

export type HumanLabel = 'correct' | 'incorrect'
export type CalibrationVerdict = HumanLabel | 'unknown'

export interface JudgeLabelEntry {
  readonly artifactHash: string
  readonly taskId: string
  readonly label: HumanLabel
}
export interface JudgeLabelSet {
  readonly format: 'alaira-judge-labels'
  readonly formatVersion: 1
  readonly labeler: string
  readonly labels: readonly JudgeLabelEntry[]
}
export interface JudgeCalibrationObservation {
  readonly artifactHash: string
  readonly taskId: string
  readonly verdict: CalibrationVerdict
}
export interface CalibrationMetadata {
  readonly judgeFingerprint: string
  /** Identity used for the simple self-labeler guard; it is not persisted. */
  readonly judgeIdentity: string
  readonly rubricHashes: readonly string[]
  readonly date: string
  /** Human-doubtful items are excluded before labelling and reported separately. */
  readonly excludedDoubtful?: number
}
export interface ConfusionMatrix {
  readonly humanCorrect: Readonly<{ readonly judgeCorrect: number, readonly judgeIncorrect: number, readonly judgeUnknown: number }>
  readonly humanIncorrect: Readonly<{ readonly judgeCorrect: number, readonly judgeIncorrect: number, readonly judgeUnknown: number }>
}
export interface WilsonMetric {
  readonly numerator: number
  readonly denominator: number
  readonly rate: number
  readonly interval: Readonly<{ readonly lower: number, readonly upper: number }>
}
export interface CalibrationMetrics {
  /** Non-unknown judge responses / all labelled responses. */
  readonly coverage: WilsonMetric
  /** Exact human/judge matches / all labelled responses; unknown is a mismatch. */
  readonly agreement: WilsonMetric
  /** Judge-correct / human-incorrect; unknown remains in the denominator. */
  readonly falseCorrectRate: WilsonMetric
  /** Cohen's kappa over only examples where the judge did not answer unknown. */
  readonly kappa: number
  readonly kappaPairs: number
}
export interface CalibrationRecord {
  readonly format: 'alaira-judge-calibration'
  readonly formatVersion: 1
  readonly judgeFingerprint: string
  readonly rubricHashes: readonly string[]
  readonly labeler: string
  readonly date: string
  readonly excludedDoubtful: number
  readonly sampleSize: number
  readonly humanIncorrect: number
  readonly matrix: ConfusionMatrix
  readonly metrics: CalibrationMetrics
  readonly minimumsMet: boolean
  readonly calibrated: boolean
}

const sha256 = /^[a-f0-9]{64}$/
const nonempty = s.string().refine(value => value.trim().length > 0, { message: 'expected nonempty text' })
const digest = s.string().regex(sha256)
const safeCount = s.number().int().nonnegative().refine(Number.isSafeInteger, { message: 'expected safe integer' })
const isoDate = s.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const instant = new Date(value)
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === value
}, { message: 'expected calendar date' })
const labelEntrySchema = s.strictObject({ artifactHash: digest, taskId: nonempty, label: s.enum(['correct', 'incorrect']) })
const labelsSchema = s.strictObject({
  format: s.literal('alaira-judge-labels'), formatVersion: s.literal(1), labeler: nonempty,
  labels: s.array(labelEntrySchema).refine(entries => entries.length > 0, { message: 'expected at least one label' }),
})
const judgeObservationSchema = s.strictObject({ artifactHash: digest, taskId: nonempty, verdict: s.enum(['correct', 'incorrect', 'unknown']) })
const cellCountsSchema = s.strictObject({ judgeCorrect: safeCount, judgeIncorrect: safeCount, judgeUnknown: safeCount })
const intervalSchema = s.strictObject({
  lower: s.number().nonnegative().refine(value => value <= 1, { message: 'expected Wilson bound in [0, 1]' }),
  upper: s.number().nonnegative().refine(value => value <= 1, { message: 'expected Wilson bound in [0, 1]' }),
})
const wilsonMetricSchema = s.strictObject({
  numerator: safeCount, denominator: safeCount,
  rate: s.number().nonnegative().refine(value => value <= 1, { message: 'expected rate in [0, 1]' }),
  interval: intervalSchema,
})
const calibrationRecordSchema = s.strictObject({
  format: s.literal('alaira-judge-calibration'), formatVersion: s.literal(1),
  judgeFingerprint: nonempty,
  rubricHashes: s.array(digest).refine(values => values.length > 0 && new Set(values).size === values.length, { message: 'expected distinct rubric hashes' }),
  labeler: nonempty, date: isoDate, excludedDoubtful: safeCount, sampleSize: safeCount, humanIncorrect: safeCount,
  matrix: s.strictObject({ humanCorrect: cellCountsSchema, humanIncorrect: cellCountsSchema }),
  metrics: s.strictObject({
    coverage: wilsonMetricSchema, agreement: wilsonMetricSchema, falseCorrectRate: wilsonMetricSchema,
    kappa: s.number(), kappaPairs: safeCount,
  }),
  minimumsMet: s.custom((value): value is boolean => typeof value === 'boolean'),
  calibrated: s.custom((value): value is boolean => typeof value === 'boolean'),
})

const MIN_LABELS = 40
const MIN_HUMAN_INCORRECT = 15

/** Parse the documented human-label JSON and reject duplicate artifact/task identities. */
export function parseJudgeLabels(raw: unknown): JudgeLabelSet {
  const parsed = labelsSchema.parse(raw)
  const seen = new Set<string>()
  for (const entry of parsed.labels) {
    const key = sampleKey(entry.artifactHash, entry.taskId)
    if (seen.has(key)) throw new RangeError('calibration-duplicate-label')
    seen.add(key)
  }
  return deepFreeze({ ...parsed, labeler: parsed.labeler.trim() })
}

/** Calculate calibration measures and create the context-bound record described in 05 §6. */
export function calibrateJudge(
  rawLabels: unknown,
  rawObservations: readonly JudgeCalibrationObservation[],
  metadata: CalibrationMetadata,
): CalibrationRecord {
  const labels = parseJudgeLabels(rawLabels)
  if (typeof metadata.judgeIdentity !== 'string' || metadata.judgeIdentity.trim().length === 0) {
    throw new RangeError('calibration-judge-identity-invalid')
  }
  if (labels.labeler.toLowerCase() === 'judge' || labels.labeler.toLowerCase().startsWith('llm')
    || labels.labeler.toLowerCase() === metadata.judgeIdentity.trim().toLowerCase()) {
    throw new RangeError('calibration-labeler-not-independent')
  }
  if (typeof metadata.judgeFingerprint !== 'string' || metadata.judgeFingerprint.trim().length === 0) {
    throw new RangeError('calibration-fingerprint-invalid')
  }
  const rubricHashes = [...metadata.rubricHashes]
  if (rubricHashes.length === 0 || rubricHashes.some(hash => !sha256.test(hash))
    || new Set(rubricHashes).size !== rubricHashes.length) {
    throw new RangeError('calibration-rubric-hashes-invalid')
  }
  rubricHashes.sort(compareText)
  const date = isoDate.parse(metadata.date)
  const excludedDoubtful = metadata.excludedDoubtful ?? 0
  safeCount.parse(excludedDoubtful)

  const observations = new Map<string, CalibrationVerdict>()
  for (const rawObservation of rawObservations) {
    const observation = judgeObservationSchema.parse(rawObservation)
    const key = sampleKey(observation.artifactHash, observation.taskId)
    if (observations.has(key)) throw new RangeError('calibration-duplicate-verdict')
    observations.set(key, observation.verdict)
  }
  if (observations.size !== labels.labels.length) throw new RangeError('calibration-sample-count-mismatch')

  const matrix = {
    humanCorrect: { judgeCorrect: 0, judgeIncorrect: 0, judgeUnknown: 0 },
    humanIncorrect: { judgeCorrect: 0, judgeIncorrect: 0, judgeUnknown: 0 },
  }
  let matches = 0
  let decidedPairs = 0
  let kappaCorrect = 0
  let kappaHumanCorrect = 0
  let kappaJudgeCorrect = 0
  let humanIncorrect = 0
  let falseCorrect = 0

  for (const label of labels.labels) {
    const key = sampleKey(label.artifactHash, label.taskId)
    const verdict = observations.get(key)
    if (verdict === undefined) throw new RangeError('calibration-verdict-missing')
    const row = label.label === 'correct' ? matrix.humanCorrect : matrix.humanIncorrect
    const column = verdict === 'correct' ? 'judgeCorrect' : verdict === 'incorrect' ? 'judgeIncorrect' : 'judgeUnknown'
    row[column]++
    if (verdict === label.label) matches++
    if (verdict !== 'unknown') {
      decidedPairs++
      if (label.label === 'correct') kappaHumanCorrect++
      if (verdict === 'correct') kappaJudgeCorrect++
      if (label.label === verdict) kappaCorrect++
    }
    if (label.label === 'incorrect') {
      humanIncorrect++
      if (verdict === 'correct') falseCorrect++
    }
  }
  const labelledKeys = new Set(labels.labels.map(label => sampleKey(label.artifactHash, label.taskId)))
  for (const key of observations.keys()) {
    if (!labelledKeys.has(key)) throw new RangeError('calibration-verdict-without-label')
  }

  const total = labels.labels.length
  const coverageCount = total - matrix.humanCorrect.judgeUnknown - matrix.humanIncorrect.judgeUnknown
  const coverage = metric(coverageCount, total)
  const agreement = metric(matches, total)
  const falseCorrectRate = metric(falseCorrect, humanIncorrect)
  const kappa = cohenKappa(kappaCorrect, kappaHumanCorrect, kappaJudgeCorrect, decidedPairs)
  const minimumsMet = total >= MIN_LABELS && humanIncorrect >= MIN_HUMAN_INCORRECT
  const calibrated = minimumsMet && coverage.rate >= 0.85 && agreement.rate >= 0.90
    && falseCorrectRate.rate <= 0.10 && kappa >= 0.70

  return deepFreeze({
    format: 'alaira-judge-calibration', formatVersion: 1,
    judgeFingerprint: metadata.judgeFingerprint.trim(), rubricHashes, labeler: labels.labeler, date,
    excludedDoubtful, sampleSize: total, humanIncorrect, matrix,
    metrics: { coverage, agreement, falseCorrectRate, kappa, kappaPairs: decidedPairs },
    minimumsMet, calibrated,
  })
}

/** Return true only for a passing calibration bound to the current judge and exact rubric-hash set. */
export function isCalibrationValid(rawRecord: unknown, judgeFingerprint: string, rubricHashes: readonly string[]): boolean {
  try {
    const record = parseCalibrationRecord(rawRecord)
    const expected = [...rubricHashes].sort(compareText)
    return record.calibrated && record.judgeFingerprint === judgeFingerprint && arraysEqual(record.rubricHashes, expected)
  } catch {
    return false
  }
}

export function parseCalibrationRecord(raw: unknown): CalibrationRecord {
  const record = calibrationRecordSchema.parse(raw)
  assertRecordConsistency(record)
  return deepFreeze(record)
}

function assertRecordConsistency(record: CalibrationRecord): void {
  const { humanCorrect, humanIncorrect } = record.matrix
  const rowCorrect = humanCorrect.judgeCorrect + humanCorrect.judgeIncorrect + humanCorrect.judgeUnknown
  const rowIncorrect = humanIncorrect.judgeCorrect + humanIncorrect.judgeIncorrect + humanIncorrect.judgeUnknown
  const total = rowCorrect + rowIncorrect
  if (total !== record.sampleSize || rowIncorrect !== record.humanIncorrect) throw new RangeError('calibration-record-count-mismatch')

  const unknown = humanCorrect.judgeUnknown + humanIncorrect.judgeUnknown
  const matched = humanCorrect.judgeCorrect + humanIncorrect.judgeIncorrect
  const falseCorrect = humanIncorrect.judgeCorrect
  const decided = total - unknown
  const correctHuman = humanCorrect.judgeCorrect + humanCorrect.judgeIncorrect
  const correctJudge = humanCorrect.judgeCorrect + humanIncorrect.judgeCorrect
  const expectedMetrics = {
    coverage: metric(decided, total),
    agreement: metric(matched, total),
    falseCorrectRate: metric(falseCorrect, rowIncorrect),
    kappa: cohenKappa(matched, correctHuman, correctJudge, decided),
  }
  if (!sameMetric(record.metrics.coverage, expectedMetrics.coverage)
    || !sameMetric(record.metrics.agreement, expectedMetrics.agreement)
    || !sameMetric(record.metrics.falseCorrectRate, expectedMetrics.falseCorrectRate)
    || record.metrics.kappaPairs !== decided
    || !near(record.metrics.kappa, expectedMetrics.kappa)) {
    throw new RangeError('calibration-record-metrics-mismatch')
  }
  const minimumsMet = total >= MIN_LABELS && rowIncorrect >= MIN_HUMAN_INCORRECT
  const calibrated = minimumsMet && expectedMetrics.coverage.rate >= 0.85 && expectedMetrics.agreement.rate >= 0.90
    && expectedMetrics.falseCorrectRate.rate <= 0.10 && expectedMetrics.kappa >= 0.70
  if (record.minimumsMet !== minimumsMet || record.calibrated !== calibrated) throw new RangeError('calibration-record-decision-mismatch')
}

function metric(numerator: number, denominator: number): WilsonMetric {
  const rate = denominator === 0 ? 0 : numerator / denominator
  return deepFreeze({ numerator, denominator, rate, interval: wilsonInterval(rate, denominator) })
}

function sameMetric(a: WilsonMetric, b: WilsonMetric): boolean {
  return a.numerator === b.numerator && a.denominator === b.denominator && near(a.rate, b.rate)
    && near(a.interval.lower, b.interval.lower) && near(a.interval.upper, b.interval.upper)
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-12
}

function cohenKappa(matches: number, humanCorrect: number, judgeCorrect: number, n: number): number {
  if (n === 0) return 0
  const observed = matches / n
  const expected = (humanCorrect * judgeCorrect + (n - humanCorrect) * (n - judgeCorrect)) / (n * n)
  const denominator = 1 - expected
  return denominator === 0 ? 0 : (observed - expected) / denominator
}

function sampleKey(artifactHash: string, taskId: string): string {
  return `${artifactHash}\u0000${taskId}`
}
function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}
