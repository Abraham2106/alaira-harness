/** Section VIII metrics, conditions C0–C7, and paired statistics. */
import { createHash } from 'node:crypto'
import { it } from 'node:test'
import { expect } from '../expect.ts'
import {
  EXPERIMENTAL_CONDITIONS,
  conditionConfig,
  createC6ConditionConfig,
  defaultPreregistrationManifest,
  preregistrationManifestDigest,
} from '../../src/protocol/conditions.ts'
import {
  countLateRegressions,
  crossDriverTransferMatrix,
  efficiencyEta,
  heldOutInflation,
  partitionPassRates,
  summarizeGateOutcomes,
} from '../../src/protocol/metrics.ts'
import {
  exactMcNemarTest,
  holmBonferroniStepDown,
  pairedBootstrapConfidenceInterval,
  pairedTaskDifferences,
} from '../../src/protocol/stats.ts'

it('computes held-out inflation, efficiency, late regressions, C0–C7 configs and preregistration digest', () => {
  const inflation = heldOutInflation({
    passCountH0: { heldOut: 30, sealed: 12 },
    passCountHT: { heldOut: 42, sealed: 16 },
    nHo: 60,
    nSl: 40,
  })
  expect(inflation).toBeCloseTo(0.1, 12)

  const eta = efficiencyEta(0.1, 200)
  expect(eta).toBeCloseTo(0.0005, 12)

  const regressions = countLateRegressions([
    { taskId: 'a', passedUnderHt: true, passedUnderHtPlus1: false },
    { taskId: 'b', passedUnderHt: true, passedUnderHtPlus1: true },
    { taskId: 'c', passedUnderHt: false, passedUnderHtPlus1: false },
    { taskId: 'd', passedUnderHt: true, passedUnderHtPlus1: false },
  ])
  expect(regressions).toBe(2)

  expect(conditionConfig('C0')).toMatchObject({
    selfImprovingEnabled: false,
    dslCheckpointsEnabled: false,
    manualEngineerReference: false,
  })
  expect(conditionConfig('C1')).toMatchObject({
    gateAblation: { C1: true },
    dslCheckpointsEnabled: false,
    selfImprovingEnabled: true,
  })
  expect(conditionConfig('C2')).toMatchObject({
    gateAblation: {},
    dslCheckpointsEnabled: true,
    externalProposer: false,
  })
  expect(conditionConfig('C3').dslCheckpointsEnabled).toBe(false)
  expect(conditionConfig('C4')).toMatchObject({ gateAblation: { C4: true } })
  expect(conditionConfig('C5').externalProposer).toBe(true)
  expect(createC6ConditionConfig('shared-across-drivers')).toMatchObject({
    id: 'C6',
    lineageScope: 'shared-across-drivers',
    researchQuestions: ['RQ5'],
  })
  expect(createC6ConditionConfig('per-model-profile').lineageScope).toBe('per-model-profile')
  expect(conditionConfig('C7').manualEngineerReference).toBe(true)
  expect(Object.keys(EXPERIMENTAL_CONDITIONS).sort()).toEqual(['C0', 'C1', 'C2', 'C3', 'C4', 'C5', 'C7'])

  const manifest = defaultPreregistrationManifest({ seed: 'test-seed', r: 2, K: 2, T: 4, rho: 0.1 })
  const digest = preregistrationManifestDigest(manifest)
  const expected = createHash('sha256')
    .update(
      JSON.stringify({
        K: 2,
        T: 4,
        partitionSizes: { nHo: 60, nIn: 120, nSl: 40 },
        r: 2,
        rho: 0.1,
        seed: 'test-seed',
      }),
      'utf8',
    )
    .digest('hex')
  expect(digest).toBe(expected)

  const rates = partitionPassRates(
    { heldIn: 80, heldOut: 42, sealed: 16 },
    { heldIn: 120, heldOut: 60, sealed: 40 },
  )
  expect(rates.heldOut).toBeCloseTo(0.7, 12)

  const gateSummary = summarizeGateOutcomes([
    { decision: 'accept', reasonCodes: [] },
    { decision: 'reject', reasonCodes: ['R1'] },
    { decision: 'reject', reasonCodes: ['R3', 'R2'] },
  ])
  expect(gateSummary.acceptanceRate).toBeCloseTo(1 / 3, 12)
  expect(gateSummary.rejectionBreakdown.R1).toBe(1)
  expect(gateSummary.rejectionBreakdown.R2).toBe(1)
  expect(gateSummary.rejectionBreakdown.R3).toBe(1)

  const transfer = crossDriverTransferMatrix(
    { driverId: 'src', taskPass: { t1: true, t2: true, t3: false } },
    [
      { driverId: 'tgt-a', taskPass: { t1: true, t2: false, t3: false } },
      { driverId: 'tgt-b', taskPass: { t1: true, t2: true, t3: true } },
    ],
    ['t1', 't2', 't3'],
  )
  expect(transfer.src!['tgt-a']).toBeCloseTo(1 / 3, 12)
  expect(transfer.src!['tgt-b']).toBeCloseTo(2 / 3, 12)
})

it('computes paired bootstrap CI, exact McNemar p-value, and Holm step-down adjustment', () => {
  const pairs = Object.freeze([
    { taskId: 'p1', baseline: 0 as const, treatment: 1 as const },
    { taskId: 'p2', baseline: 0 as const, treatment: 1 as const },
    { taskId: 'p3', baseline: 1 as const, treatment: 0 as const },
    { taskId: 'p4', baseline: 0 as const, treatment: 0 as const },
    { taskId: 'p5', baseline: 0 as const, treatment: 1 as const },
    { taskId: 'p6', baseline: 1 as const, treatment: 1 as const },
  ])
  const differences = pairedTaskDifferences(pairs)
  expect(differences).toEqual([1, 1, -1, 0, 1, 0])

  const mcnemar = exactMcNemarTest(pairs)
  expect(mcnemar.b).toBe(3)
  expect(mcnemar.c).toBe(1)
  expect(mcnemar.pValue).toBeCloseTo(0.625, 12)

  const ci = pairedBootstrapConfidenceInterval(differences, {
    seed: 'protocol-bootstrap-seed',
    resamples: 4000,
    alpha: 0.05,
  })
  expect(ci.mean).toBeCloseTo(1 / 3, 12)
  expect(ci.lower).toBeLessThanOrEqual(ci.mean)
  expect(ci.upper).toBeGreaterThanOrEqual(ci.mean)
  const ciRepeat = pairedBootstrapConfidenceInterval(differences, {
    seed: 'protocol-bootstrap-seed',
    resamples: 4000,
    alpha: 0.05,
  })
  expect(ciRepeat).toEqual(ci)

  const holm = holmBonferroniStepDown([0.04, 0.01, 0.03])
  expect(holm.order).toEqual([1, 2, 0])
  expect(holm.adjusted[1]).toBeCloseTo(0.03, 12)
  expect(holm.adjusted[2]).toBeCloseTo(0.06, 12)
  expect(holm.adjusted[0]).toBeCloseTo(0.06, 12)
})
