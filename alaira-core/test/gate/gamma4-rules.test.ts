/** Gate gamma-4 rules in isolation (MOCK inputs): version selection, R1 basis, R3 anchor and the exact paired test. */
import { expect, it } from '../harness.ts'
import {
  GATE_VERSION, GATE_VERSION_GAMMA_4, evaluateGate, gateVersionFor, isReadableGateVersion, pairTaskOutcomes,
  pairedSignTestPValue, pairedSignTestRejects, r1AcceptBasis, r3CostReference, validatePairedOutcomes,
  type GateBaselineInput, type GateCandidateInput, type GateConfig,
} from '../../src/gate/index.ts'
import { defaultPreregistrationManifest, preregistrationManifestDigest } from '../../src/protocol/index.ts'

const held = (passMean: number) => ({ passMean, costMean: 0, violations: 0 })
const cost = (total: number, complete = true) => ({ unit: 'tokens' as const, total, complete })

function baseline(overrides: Partial<GateBaselineInput> = {}): GateBaselineInput {
  return { cost: cost(100), metrics: { heldIn: held(0.5), heldOut: held(0.5) }, context: { samePlan: true }, ...overrides }
}

function candidate(heldIn: number, heldOut: number, overrides: Partial<GateCandidateInput> = {}): GateCandidateInput {
  return {
    cost: cost(100), metrics: { heldIn: held(heldIn), heldOut: held(heldOut) }, context: { samePlan: true },
    admissible: true, toolTestsGreen: true, requiredExecutions: { required: 4, completed: 4, withinLimits: 4, errorOrUnsupported: 0 },
    ...overrides,
  }
}

it('selects gamma-4 only when an opt-in field is set and reads both versions', () => {
  expect(gateVersionFor({})).toBe(GATE_VERSION)
  expect(gateVersionFor({ kappa: 0.1 })).toBe(GATE_VERSION_GAMMA_4)
  expect(gateVersionFor({ alpha: 0.05 })).toBe(GATE_VERSION_GAMMA_4)
  expect([GATE_VERSION, GATE_VERSION_GAMMA_4].every(isReadableGateVersion)).toBe(true)
  expect(isReadableGateVersion('gamma-2')).toBe(false)
})

it('keeps the gamma-3 result shape and decisions when no opt-in field is set', () => {
  const tie = evaluateGate(baseline(), candidate(0.5, 0.5, { cost: cost(10) }), { rho: 0.1 })
  expect(tie).toEqual({ decision: 'reject', reasonCodes: ['R1'], deltas: { heldIn: 0, heldOut: 0 } })
  expect(Object.keys(evaluateGate(baseline(), candidate(0.6, 0.5), { rho: 0.1 })).sort()).toEqual(['decision', 'deltas', 'reasonCodes'])
  // Gamma-3 ignores a supplied anchor: R3 still uses the round's baseline.
  expect(evaluateGate(baseline({ costAnchor: cost(50) }), candidate(0.6, 0.5, { cost: cost(105) }), { rho: 0.1 }).decision).toBe('accept')
})

it('accepts simpler-or-cheaper only without a drop, by the kappa margin, with complete costs', () => {
  const kappa: GateConfig = { rho: 0.1, kappa: 0.2 }
  expect(r1AcceptBasis(baseline(), candidate(0.5, 0.5, { cost: cost(80) }), kappa)).toBe('simpler-or-cheaper')
  expect(r1AcceptBasis(baseline(), candidate(0.5, 0.5, { cost: cost(81) }), kappa)).toBeNull()
  expect(r1AcceptBasis(baseline(), candidate(0.5, 0.5, { cost: cost(10, false) }), kappa)).toBeNull()
  expect(r1AcceptBasis(baseline({ cost: cost(100, false) }), candidate(0.5, 0.5, { cost: cost(10) }), kappa)).toBeNull()
  // A free baseline cannot be undercut by another free run.
  expect(r1AcceptBasis(baseline({ cost: cost(0) }), candidate(0.5, 0.5, { cost: cost(0) }), kappa)).toBeNull()
  expect(r1AcceptBasis(baseline({ profileBytes: 100 }), candidate(0.5, 0.5, { profileBytes: 99 }), kappa)).toBe('simpler-or-cheaper')
  expect(r1AcceptBasis(baseline({ profileBytes: 100 }), candidate(0.5, 0.5, { profileBytes: 100 }), kappa)).toBeNull()
  expect(r1AcceptBasis(baseline({ profileBytes: 100 }), candidate(0.5, 0.5, { profileBytes: 99.5 }), kappa)).toBeNull()
  expect(r1AcceptBasis(baseline(), candidate(0.49, 0.6, { cost: cost(1), profileBytes: 0 }), kappa)).toBeNull()
  expect(r1AcceptBasis(baseline(), candidate(0.6, 0.5), kappa)).toBe('gain')
  expect(r1AcceptBasis(baseline(), candidate(0.5, 0.5, { cost: cost(1), context: { samePlan: false } }), kappa)).toBeNull()
  for (const bad of [0, 1, -0.1, Number.NaN]) {
    expect(() => evaluateGate(baseline(), candidate(0.6, 0.5), { rho: 0.1, kappa: bad })).toThrow('invalid kappa')
    expect(() => evaluateGate(baseline(), candidate(0.6, 0.5), { rho: 0.1, alpha: bad })).toThrow('invalid alpha')
  }
})

it('anchors gamma-4 R3 to the supplied first baseline and records the evidence', () => {
  const config: GateConfig = { rho: 0.1, kappa: 0.1 }
  const promoted = baseline({ cost: cost(110), costAnchor: cost(100) })
  expect(r3CostReference(promoted, config)).toEqual(cost(100))
  expect(r3CostReference(promoted, { rho: 0.1 } as GateConfig)).toEqual(cost(110))
  const result = evaluateGate(promoted, candidate(0.6, 0.5, { cost: cost(115) }), config)
  expect(result).toMatchObject({ decision: 'reject', reasonCodes: ['R3'] })
  expect(result.evidence).toEqual({ baselineCost: { total: 110, complete: true }, candidateCost: { total: 115, complete: true }, costAnchor: { total: 100, complete: true } })
  expect(evaluateGate(promoted, candidate(0.6, 0.5, { cost: cost(110) }), config)).toMatchObject({ decision: 'accept', acceptBasis: 'gain' })
  // An incomplete anchor cannot bound anything.
  expect(evaluateGate(baseline({ costAnchor: cost(100, false) }), candidate(0.6, 0.5), config).reasonCodes).toEqual(['R3'])
})

it('computes the exact one-sided paired sign test and compares it to alpha without rounding', () => {
  expect(pairedSignTestPValue({ improved: 5, worsened: 0 })).toBe(1 / 32)
  expect(pairedSignTestPValue({ improved: 8, worsened: 2 })).toBe(56 / 1024)
  expect(pairedSignTestPValue({ improved: 0, worsened: 0 })).toBe(1)
  // p must be strictly below alpha: 1/32 at alpha 1/32 is not a gain.
  expect(pairedSignTestRejects({ improved: 5, worsened: 0 }, 1 / 32)).toBe(false)
  expect(pairedSignTestRejects({ improved: 6, worsened: 0 }, 1 / 32)).toBe(true)
  expect(pairedSignTestRejects({ improved: 8, worsened: 2 }, 0.05)).toBe(false)
  expect(pairedSignTestRejects(undefined, 0.05)).toBe(false)
  expect(pairedSignTestRejects({ improved: 6, worsened: 0 }, 1)).toBe(false)
  expect(validatePairedOutcomes({ improved: 1.5, worsened: 0 })).toBeUndefined()
  expect(validatePairedOutcomes({ improved: 10_000, worsened: 1 })).toBeUndefined()
  const alpha: GateConfig = { rho: 0.1, alpha: 0.05 }
  expect(r1AcceptBasis(baseline(), candidate(0.6, 0.5), alpha)).toBeNull()
  expect(r1AcceptBasis(baseline(), candidate(0.6, 0.5, { pairedOutcomes: { improved: 5, worsened: 0 } }), alpha)).toBe('gain')
})

it('pairs per-task outcomes one to one, or not at all', () => {
  const row = (taskId: string, passed: boolean, repetition = 0) => ({ partition: 'held-in', taskId, taskVersion: '1', repetition, passed })
  const before = [row('a', false), row('b', true), row('c', true)]
  expect(pairTaskOutcomes(before, [row('a', true), row('b', false), row('c', true)])).toEqual({ improved: 1, worsened: 1 })
  expect(pairTaskOutcomes(before, [row('a', true), row('b', true)])).toBeUndefined()
  expect(pairTaskOutcomes(before, [row('a', true), row('a', true), row('c', true)])).toBeUndefined()
  expect(pairTaskOutcomes(before, [row('a', true), row('b', true), row('c', true, 1)])).toBeUndefined()
})

it('hashes kappa and alpha into the preregistration only when set', () => {
  const plain = defaultPreregistrationManifest({ seed: 'test-seed', r: 2, K: 2, T: 4, rho: 0.1 })
  expect(Object.keys(plain)).not.toContain('kappa')
  const withKappa = defaultPreregistrationManifest({ seed: 'test-seed', r: 2, K: 2, T: 4, rho: 0.1, kappa: 0.1 })
  expect(preregistrationManifestDigest(withKappa)).not.toBe(preregistrationManifestDigest(plain))
  expect(preregistrationManifestDigest({ ...withKappa, kappa: 0.2 })).not.toBe(preregistrationManifestDigest(withKappa))
})
