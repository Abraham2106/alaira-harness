import assert from 'node:assert/strict'
import { test } from 'node:test'
import { wilsonInterval } from '../../src/evals/stats.ts'
import { calibrateJudge, isCalibrationValid, parseJudgeLabels } from '../../src/evals/calibration.ts'

const fingerprint = 'judge-digest'
const rubricHash = 'a'.repeat(64)
const date = '2026-11-24'
const metadata = { judgeFingerprint: fingerprint, judgeIdentity: 'local-judge/model', rubricHashes: [rubricHash], date }
type Verdict = 'correct' | 'incorrect' | 'unknown'
type CellCounts = { correct: number, incorrect: number, unknown: number }

function samples(humanCorrect: CellCounts, humanIncorrect: CellCounts, labeler = 'reviewer:human') {
  const labels: { artifactHash: string, taskId: string, label: 'correct' | 'incorrect' }[] = []
  const observations: { artifactHash: string, taskId: string, verdict: Verdict }[] = []
  let seq = 0
  const addRow = (human: 'correct' | 'incorrect', row: CellCounts) => {
    for (const [verdict, count] of Object.entries(row) as [Verdict, number][]) {
      for (let index = 0; index < count; index++) {
        const taskId = `fixture-${seq}`
        const artifactHash = seq.toString(16).padStart(64, '0')
        labels.push({ artifactHash, taskId, label: human })
        observations.push({ artifactHash, taskId, verdict })
        seq++
      }
    }
  }
  addRow('correct', humanCorrect)
  addRow('incorrect', humanIncorrect)
  return {
    labelSet: { format: 'alaira-judge-labels' as const, formatVersion: 1 as const, labeler, labels },
    observations,
  }
}

const exactVector = () => samples(
  { correct: 22, incorrect: 1, unknown: 0 },
  { correct: 2, incorrect: 15, unknown: 0 },
)

test('computes the documented vector and Wilson intervals with the real stats helper', () => {
  // Human correct/judge correct=22, correct/incorrect=1, incorrect/correct=2, incorrect/incorrect=15.
  const { labelSet, observations } = exactVector()
  const record = calibrateJudge(labelSet, observations, metadata)
  assert.deepEqual(record.matrix, {
    humanCorrect: { judgeCorrect: 22, judgeIncorrect: 1, judgeUnknown: 0 },
    humanIncorrect: { judgeCorrect: 2, judgeIncorrect: 15, judgeUnknown: 0 },
  })
  assert.equal(record.sampleSize, 40)
  assert.equal(record.metrics.coverage.rate, 1)
  assert.equal(record.metrics.agreement.rate, 37 / 40)
  assert.equal(record.metrics.falseCorrectRate.rate, 2 / 17)
  assert.ok(Math.abs(record.metrics.kappa - 0.845360824742268) < 1e-12)
  assert.deepEqual(record.metrics.coverage.interval, wilsonInterval(1, 40))
  assert.deepEqual(record.metrics.agreement.interval, wilsonInterval(37 / 40, 40))
  assert.deepEqual(record.metrics.falseCorrectRate.interval, wilsonInterval(2 / 17, 17))
  assert.equal(record.calibrated, false)
  assert.equal(record.minimumsMet, true)
  assert.ok(Object.isFrozen(record) && Object.isFrozen(record.matrix.humanCorrect))
})

test('counts unknown as uncovered and an agreement mismatch while excluding it from kappa', () => {
  const { labelSet, observations } = samples(
    { correct: 1, incorrect: 0, unknown: 0 },
    { correct: 0, incorrect: 1, unknown: 1 },
  )
  const record = calibrateJudge(labelSet, observations, metadata)
  assert.equal(record.metrics.coverage.numerator, 2)
  assert.equal(record.metrics.coverage.denominator, 3)
  assert.equal(record.metrics.agreement.numerator, 2)
  assert.equal(record.metrics.agreement.denominator, 3)
  assert.equal(record.metrics.falseCorrectRate.numerator, 0)
  assert.equal(record.metrics.falseCorrectRate.denominator, 2)
  assert.equal(record.metrics.kappaPairs, 2)
  assert.deepEqual(record.matrix.humanIncorrect, { judgeCorrect: 0, judgeIncorrect: 1, judgeUnknown: 1 })
})

test('enforces the 40-label and 15-negative minimums and every calibration threshold', () => {
  const pass40 = samples({ correct: 25, incorrect: 0, unknown: 0 }, { correct: 0, incorrect: 15, unknown: 0 })
  const passing = calibrateJudge(pass40.labelSet, pass40.observations, metadata)
  assert.equal(passing.minimumsMet, true)
  assert.equal(passing.calibrated, true)

  const missingTotal = samples({ correct: 24, incorrect: 0, unknown: 0 }, { correct: 0, incorrect: 15, unknown: 0 })
  assert.equal(calibrateJudge(missingTotal.labelSet, missingTotal.observations, metadata).minimumsMet, false)
  const missingNegatives = samples({ correct: 26, incorrect: 0, unknown: 0 }, { correct: 0, incorrect: 14, unknown: 0 })
  assert.equal(calibrateJudge(missingNegatives.labelSet, missingNegatives.observations, metadata).minimumsMet, false)
  const insufficientCoverage = samples({ correct: 20, incorrect: 0, unknown: 5 }, { correct: 0, incorrect: 15, unknown: 0 })
  assert.equal(calibrateJudge(insufficientCoverage.labelSet, insufficientCoverage.observations, metadata).calibrated, false)
})

test('parses labels strictly and rejects duplicates, missing artifacts, and non-independent labelers', () => {
  const labels = {
    format: 'alaira-judge-labels', formatVersion: 1, labeler: 'human',
    labels: [{ artifactHash: 'b'.repeat(64), taskId: 'x', label: 'incorrect' }],
  }
  assert.equal(parseJudgeLabels(labels).labels.length, 1)
  assert.throws(() => parseJudgeLabels({ ...labels, labels: [...labels.labels, ...labels.labels] }), /calibration-duplicate-label/)
  assert.throws(() => parseJudgeLabels({ ...labels, labels: [{ ...labels.labels[0], artifactHash: '' }] }))
  assert.throws(() => parseJudgeLabels({ ...labels, extra: true }))
  for (const labeler of ['judge', 'llm-reviewer', 'local-judge/model']) {
    assert.throws(() => calibrateJudge({ ...labels, labeler }, [
      { artifactHash: 'b'.repeat(64), taskId: 'x', verdict: 'incorrect' },
    ], metadata))
  }
})

test('requires one-to-one label and verdict matches', () => {
  const { labelSet, observations } = samples({ correct: 1, incorrect: 0, unknown: 0 }, { correct: 0, incorrect: 1, unknown: 0 })
  assert.throws(() => calibrateJudge(labelSet, observations.slice(0, 1), metadata), /calibration-sample-count-mismatch/)
  assert.throws(() => calibrateJudge(labelSet, [...observations, observations[0]!], metadata), /calibration-duplicate-verdict/)
  assert.throws(() => calibrateJudge(labelSet, observations.map(row => ({ ...row, taskId: 'outside' })), metadata), /calibration-verdict-missing/)
})


test('returns zero kappa when there are no decided judge pairs and records excluded doubtful cases', () => {
  const unknownOnly = samples({ correct: 0, incorrect: 0, unknown: 1 }, { correct: 0, incorrect: 0, unknown: 1 })
  const record = calibrateJudge(unknownOnly.labelSet, unknownOnly.observations, { ...metadata, excludedDoubtful: 3 })
  assert.equal(record.metrics.kappaPairs, 0)
  assert.equal(record.metrics.kappa, 0)
  assert.equal(record.excludedDoubtful, 3)
})
test('validates records against the judge fingerprint and exact sorted rubric hashes', () => {
  const pass = samples({ correct: 25, incorrect: 0, unknown: 0 }, { correct: 0, incorrect: 15, unknown: 0 })
  const record = calibrateJudge(pass.labelSet, pass.observations, { ...metadata, rubricHashes: [rubricHash, 'c'.repeat(64)] })
  assert.equal(isCalibrationValid(record, fingerprint, ['c'.repeat(64), rubricHash]), true)
  assert.equal(isCalibrationValid(record, 'other-judge', ['c'.repeat(64), rubricHash]), false)
  assert.equal(isCalibrationValid(record, fingerprint, [rubricHash]), false)
  assert.equal(isCalibrationValid({ ...record, extra: true }, fingerprint, [rubricHash, 'c'.repeat(64)]), false)
  assert.equal(isCalibrationValid({ ...record, calibrated: true, metrics: { ...record.metrics, kappa: 0.5 } }, fingerprint, [rubricHash, 'c'.repeat(64)]), false)
})
