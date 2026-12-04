/** Pipeline: sanitized JSONL shape → gate summary → synthetic McNemar/Holm/bootstrap. Not C0–C7. */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import {
  SYNTHETIC_PIPELINE_LABEL,
  consumeSanitizedLineageJsonl,
  evaluateSyntheticPairedStudy,
} from '../src/lineage-export-analysis.ts'

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../')
const preregPath = join(workspace, 'alaira/archivo/planificacion/evidencias/G4-preregistration-2026-11-12.json')

it('consumes sanitized lineage JSONL and analyzes labeled synthetic pairs without writing prereg results', () => {
  const jsonl = [
    JSON.stringify({
      kind: 'candidate',
      sequence: 1,
      digest: 'aa'.repeat(32),
      decision: 'reject',
      reasonCodes: ['R3'],
      roundId: 'r-reject',
      candidateId: 'c-cost',
      diffDigest: 'bb'.repeat(32),
      gateVersion: 'gamma-3',
    }),
    JSON.stringify({
      kind: 'candidate',
      sequence: 2,
      digest: 'cc'.repeat(32),
      decision: 'accept',
      reasonCodes: [],
      roundId: 'r-accept',
      candidateId: 'c-good',
      diffDigest: 'dd'.repeat(32),
      gateVersion: 'gamma-3',
    }),
    JSON.stringify({
      kind: 'verification-mark',
      sequence: 3,
      digest: 'ee'.repeat(32),
      artifactDigest: 'ff'.repeat(32),
      metricsDigest: '11'.repeat(32),
      ledgerSequence: 2,
    }),
  ].join('\n') + '\n'

  const consumed = consumeSanitizedLineageJsonl(jsonl)
  expect(consumed.forbiddenHits).toEqual([])
  expect(consumed.candidates.map(row => row.decision)).toEqual(['reject', 'accept'])
  expect(consumed.marks).toHaveLength(1)
  expect(consumed.marks[0]?.digest).toMatch(/^[a-f0-9]{64}$/)
  expect(consumed.gateSummary).toMatchObject({ accepted: 1, rejected: 1, rejectionBreakdown: { R3: 1 } })

  const synthetic = evaluateSyntheticPairedStudy({
    label: SYNTHETIC_PIPELINE_LABEL,
    source: 'fixture-synthetic-vectors',
    notPreregistered: true,
    bootstrap: { seed: 'g4-pipeline-verification-synthetic-2026-11-12', resamples: 4000, alpha: 0.05 },
    comparisons: [
      {
        id: 'synthetic-A-not-C0C7',
        pairs: [
          { taskId: 'syn-1', baseline: 0, treatment: 1 },
          { taskId: 'syn-2', baseline: 0, treatment: 1 },
          { taskId: 'syn-3', baseline: 1, treatment: 0 },
          { taskId: 'syn-4', baseline: 0, treatment: 0 },
          { taskId: 'syn-5', baseline: 0, treatment: 1 },
          { taskId: 'syn-6', baseline: 1, treatment: 1 },
        ],
      },
      {
        id: 'synthetic-B-not-C0C7',
        pairs: [
          { taskId: 'syn-7', baseline: 0, treatment: 1 },
          { taskId: 'syn-8', baseline: 0, treatment: 1 },
          { taskId: 'syn-9', baseline: 0, treatment: 1 },
          { taskId: 'syn-10', baseline: 1, treatment: 1 },
        ],
      },
      {
        id: 'synthetic-C-tied-not-C0C7',
        pairs: [
          { taskId: 'syn-11', baseline: 1, treatment: 1 },
          { taskId: 'syn-12', baseline: 0, treatment: 0 },
        ],
      },
    ],
  })
  expect(synthetic.notPreregistered).toBe(true)
  expect(synthetic.notC0C7).toBe(true)
  expect(synthetic.comparisons[0]?.mcnemar).toMatchObject({ b: 3, c: 1 })
  expect(synthetic.comparisons[0]?.mcnemar.pValue).toBeCloseTo(0.625, 12)
  expect(synthetic.comparisons[2]?.mcnemar.pValue).toBe(1)
  expect(synthetic.holm.adjusted).toHaveLength(3)

  const prereg = JSON.parse(readFileSync(preregPath, 'utf8')) as { analysisPlan: { pairedStats: null } }
  expect(prereg.analysisPlan.pairedStats).toBeNull()
})
