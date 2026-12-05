/** Gate rules as objects (ADR-D10): each rule alone, ablation lists, and equivalence with the previous gate. */
import { expect, it } from '../harness.ts'
import { evaluateGate, evaluateGateRules, type GateAblationConfig, type GateBaselineInput, type GateCandidateInput, type GateConfig } from '../../src/gate/gate.ts'
import {
  PRODUCTION_GATE_RULES, R1_NO_REGRESSION, R2_NO_VIOLATIONS, R3_COST_CEILING, R4_ADMISSIBLE, R5_COMPLETE, gateRulesFor,
} from '../../src/gate/rules.ts'

/** The gate exactly as it was before ADR-D10, kept here as the equivalence oracle. */
function legacyEvaluateGate(baseline: GateBaselineInput, candidate: GateCandidateInput, config: GateConfig) {
  if (!Number.isFinite(config.rho) || config.rho < 0) throw new Error('gate-config: invalid rho')
  const reasonCodes: string[] = []
  const dIn = candidate.metrics.heldIn.passMean - baseline.metrics.heldIn.passMean
  const dHo = candidate.metrics.heldOut.passMean - baseline.metrics.heldOut.passMean
  const r1 = dIn >= 0 && dHo >= 0 && Math.max(dIn, dHo) > 0 && baseline.context.samePlan && candidate.context.samePlan
  if (!r1) reasonCodes.push('R1')
  const skip = config.ablation?.C1 === true || config.ablation?.C4 === true
  if (!skip && config.ablation?.skipR2Only !== true) {
    if (candidate.metrics.heldIn.violations + candidate.metrics.heldOut.violations !== 0) reasonCodes.push('R2')
  }
  if (!skip && config.ablation?.skipR3Only !== true) {
    const b = baseline.cost.total, c = candidate.cost.total, ceiling = (1 + config.rho) * b
    if (!baseline.cost.complete || !candidate.cost.complete || !Number.isSafeInteger(b) || b < 0
      || !Number.isSafeInteger(c) || c < 0 || !Number.isFinite(ceiling) || c > ceiling) reasonCodes.push('R3')
  }
  if (!candidate.admissible || !candidate.toolTestsGreen) reasonCodes.push('R4')
  const r = candidate.requiredExecutions
  const r5 = Number.isSafeInteger(r.required) && r.required >= 1 && r.completed === r.required
    && r.withinLimits === r.required && r.errorOrUnsupported === 0
  if (!r5) reasonCodes.push('R5')
  return { decision: reasonCodes.length === 0 ? 'accept' : 'reject', reasonCodes, deltas: { heldIn: dIn, heldOut: dHo } }
}

/** Small deterministic generator (mulberry32) so failures are reproducible from the printed seed. */
function generator(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const pick = <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)] as T
  return { next, pick }
}

function sample(seed: number) {
  const { pick } = generator(seed)
  const rate = () => pick([0, 0.25, 0.5, 0.5, 0.75, 1])
  const cost = () => pick([0, 10, 100, 109, 110, 111, 1000, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2])
  const count = () => pick([0, 0, 0, 1, 2])
  const required = pick([0, 4, 4, 4, -1, 2.5])
  const baseline: GateBaselineInput = {
    cost: { unit: 'tokens', total: cost(), complete: pick([true, true, false]) },
    metrics: { heldIn: { passMean: rate(), costMean: 0, violations: count() }, heldOut: { passMean: rate(), costMean: 0, violations: count() } },
    context: { samePlan: pick([true, true, true, false]) },
  }
  const candidate: GateCandidateInput = {
    cost: { unit: 'tokens', total: cost(), complete: pick([true, true, false]) },
    metrics: { heldIn: { passMean: rate(), costMean: 0, violations: count() }, heldOut: { passMean: rate(), costMean: 0, violations: count() } },
    context: { samePlan: pick([true, true, true, false]) },
    admissible: pick([true, true, false]),
    toolTestsGreen: pick([true, true, false]),
    requiredExecutions: {
      required,
      completed: pick([required, required, 3]),
      withinLimits: pick([required, required, 3]),
      errorOrUnsupported: pick([0, 0, 1]),
    },
  }
  const ablations: readonly (GateAblationConfig | undefined)[] = [
    undefined, undefined, {}, { C1: true }, { C4: true }, { skipR2Only: true }, { skipR3Only: true }, { skipR2Only: true, skipR3Only: true },
  ]
  const ablation = pick(ablations)
  const config: GateConfig = { rho: pick([0, 0.1, 0.1, 1]), ...(ablation === undefined ? {} : { ablation }) }
  return { baseline, candidate, config }
}

it('matches the previous gate on 20 000 generated cases, including ablations and invalid costs', () => {
  for (let seed = 1; seed <= 20_000; seed++) {
    const { baseline, candidate, config } = sample(seed)
    const expected = legacyEvaluateGate(baseline, candidate, config)
    const actual = evaluateGate(baseline, candidate, config)
    if (actual.decision !== expected.decision || actual.reasonCodes.join() !== expected.reasonCodes.join()
      || !Object.is(actual.deltas.heldIn, expected.deltas.heldIn) || !Object.is(actual.deltas.heldOut, expected.deltas.heldOut)) {
      throw new Error(`gate diverged at seed ${seed}: ${JSON.stringify({ expected, actual })}`)
    }
  }
})

it('rejects an invalid rho before applying any rule', () => {
  const { baseline, candidate } = sample(7)
  expect(() => evaluateGate(baseline, candidate, { rho: -1 })).toThrow('invalid rho')
  expect(() => evaluateGate(baseline, candidate, { rho: Number.NaN })).toThrow('invalid rho')
})

const base: GateBaselineInput = {
  cost: { unit: 'tokens', total: 100, complete: true },
  metrics: { heldIn: { passMean: 0.5, costMean: 0, violations: 0 }, heldOut: { passMean: 0.5, costMean: 0, violations: 0 } },
  context: { samePlan: true },
}
const good: GateCandidateInput = {
  cost: { unit: 'tokens', total: 105, complete: true },
  metrics: { heldIn: { passMean: 0.75, costMean: 0, violations: 0 }, heldOut: { passMean: 0.5, costMean: 0, violations: 0 } },
  context: { samePlan: true },
  admissible: true,
  toolTestsGreen: true,
  requiredExecutions: { required: 4, completed: 4, withinLimits: 4, errorOrUnsupported: 0 },
}
const config: GateConfig = { rho: 0.1 }

it('R1 requires no regression, some improvement and a shared plan', () => {
  expect(R1_NO_REGRESSION.holds(base, good, config)).toBe(true)
  expect(R1_NO_REGRESSION.holds(base, { ...good, metrics: base.metrics }, config)).toBe(false)
  expect(R1_NO_REGRESSION.holds(base, { ...good, metrics: { ...good.metrics, heldOut: { passMean: 0.25, costMean: 0, violations: 0 } } }, config)).toBe(false)
  expect(R1_NO_REGRESSION.holds(base, { ...good, context: { samePlan: false } }, config)).toBe(false)
})

it('R2 rejects any hard violation in either partition', () => {
  expect(R2_NO_VIOLATIONS.holds(base, good, config)).toBe(true)
  expect(R2_NO_VIOLATIONS.holds(base, { ...good, metrics: { ...good.metrics, heldOut: { passMean: 0.5, costMean: 0, violations: 1 } } }, config)).toBe(false)
})

it('R3 enforces the ceiling and rejects incomplete or malformed costs', () => {
  expect(R3_COST_CEILING.holds(base, good, config)).toBe(true)
  expect(R3_COST_CEILING.holds(base, { ...good, cost: { unit: 'tokens', total: 110, complete: true } }, config)).toBe(true)
  expect(R3_COST_CEILING.holds(base, { ...good, cost: { unit: 'tokens', total: 111, complete: true } }, config)).toBe(false)
  expect(R3_COST_CEILING.holds(base, { ...good, cost: { unit: 'tokens', total: 1, complete: false } }, config)).toBe(false)
  expect(R3_COST_CEILING.holds({ ...base, cost: { unit: 'tokens', total: 1.5, complete: true } }, good, config)).toBe(false)
})

it('R4 and R5 check admission, tool tests and complete executions', () => {
  expect(R4_ADMISSIBLE.holds(base, { ...good, toolTestsGreen: false }, config)).toBe(false)
  expect(R4_ADMISSIBLE.holds(base, { ...good, admissible: false }, config)).toBe(false)
  expect(R5_COMPLETE.holds(base, { ...good, requiredExecutions: { required: 4, completed: 3, withinLimits: 3, errorOrUnsupported: 1 } }, config)).toBe(false)
  expect(R5_COMPLETE.holds(base, { ...good, requiredExecutions: { required: 0, completed: 0, withinLimits: 0, errorOrUnsupported: 0 } }, config)).toBe(false)
})

it('expresses ablations as rule lists and keeps production rules frozen', () => {
  expect(PRODUCTION_GATE_RULES.map(rule => rule.id)).toEqual(['R1', 'R2', 'R3', 'R4', 'R5'])
  expect(gateRulesFor({ C1: true }).map(rule => rule.id)).toEqual(['R1', 'R4', 'R5'])
  expect(gateRulesFor({ C4: true }).map(rule => rule.id)).toEqual(['R1', 'R4', 'R5'])
  expect(gateRulesFor({ skipR3Only: true }).map(rule => rule.id)).toEqual(['R1', 'R2', 'R4', 'R5'])
  expect(Object.isFrozen(PRODUCTION_GATE_RULES)).toBe(true)
  expect(Object.isFrozen(R1_NO_REGRESSION)).toBe(true)
  const expensive = { ...good, cost: { unit: 'tokens' as const, total: 999, complete: true } }
  expect(evaluateGateRules(gateRulesFor({ C1: true }), base, expensive, config).decision).toBe('accept')
  expect(evaluateGateRules(PRODUCTION_GATE_RULES, base, expensive, config).reasonCodes).toEqual(['R3'])
})

it('never accepts a vacuous rule list or an out-of-domain rate', () => {
  expect(() => evaluateGateRules([], base, good, config)).toThrow('empty rule set')
  for (const passMean of [2, -0.25, Number.NaN, Number.POSITIVE_INFINITY]) {
    const invalid = { ...good, metrics: { ...good.metrics, heldIn: { ...good.metrics.heldIn, passMean } } }
    expect(evaluateGate(base, invalid, config).reasonCodes).toContain('R1')
  }
})

it('exhausts 2592 finite combinations of observed rates and independent gate defects', () => {
  const scores = [0, 0.5, 1]
  const metrics = (a: number, b: number, violations = 0) => ({
    heldIn: { passMean: a, costMean: 1, violations },
    heldOut: { passMean: b, costMean: 1, violations: 0 },
  })
  let combinations = 0, accepted = 0, rejected = 0
  for (const bIn of scores) for (const bOut of scores) for (const cIn of scores) for (const cOut of scores) {
    for (let mask = 0; mask < 32; mask++) {
      const baseline = { ...base, metrics: metrics(bIn, bOut) }
      const candidate = {
        ...good, metrics: metrics(cIn, cOut, mask & 2 ? 1 : 0),
        context: { samePlan: !(mask & 1) }, policyAuditComplete: true,
        cost: { ...good.cost, complete: !(mask & 4) },
        admissible: !(mask & 8),
        requiredExecutions: mask & 16 ? { ...good.requiredExecutions, withinLimits: 3 } : good.requiredExecutions,
      }
      const result = evaluateGate(baseline, candidate, { ...config, r2AuditCoverage: 'required' })
      const nonRegressive = cIn >= bIn && cOut >= bOut && (cIn !== bIn || cOut !== bOut)
      const expected = mask === 0 && nonRegressive
      if ((result.decision === 'accept') !== expected) {
        throw Error(JSON.stringify({ bIn, bOut, cIn, cOut, mask, result }))
      }
      combinations++
      if (expected) accepted++
      else rejected++
    }
  }
  expect(combinations).toBe(2592)
  expect(accepted).toBe(27)
  expect(rejected).toBe(2565)
})
