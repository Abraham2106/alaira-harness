/**
 * Acceptance rules R1–R5 as independent objects (ADR-D10). The production list is a constant of the core and is not
 * an editable surface; an ablation is a different list, chosen before a campaign and recorded in its plan.
 */
import type {
  GateAblationConfig, GateAcceptBasis, GateBaselineInput, GateCandidateInput, GateConfig, GateCost, GateRequiredExecutions,
} from './gate.ts'
import { pairedSignTestRejects } from './paired-test.ts'
import { GATE_VERSION_GAMMA_4, gateVersionFor } from './version.ts'

export type GateRuleId = 'R1' | 'R2' | 'R3' | 'R4' | 'R5'

export interface GateRule {
  readonly id: GateRuleId
  /** One-line statement of what the rule requires, shown in reports. */
  readonly statement: string
  /** True when the candidate satisfies the rule. Pure: no I/O, no clock. */
  holds(baseline: GateBaselineInput, candidate: GateCandidateInput, config: GateConfig): boolean
}

/** Freeze a rule while keeping its callback parameters typed. */
function defineRule(rule: GateRule): GateRule {
  return Object.freeze(rule)
}

/** Pass-rate changes of the candidate against the baseline. */
export function gateDeltas(baseline: GateBaselineInput, candidate: GateCandidateInput): { heldIn: number, heldOut: number } {
  return {
    heldIn: candidate.metrics.heldIn.passMean - baseline.metrics.heldIn.passMean,
    heldOut: candidate.metrics.heldOut.passMean - baseline.metrics.heldOut.passMean,
  }
}

const natural = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/** Gamma-4: the stored profile shrank, or both costs are complete and the candidate is cheaper by the kappa margin. */
function simplerOrCheaper(baseline: GateBaselineInput, candidate: GateCandidateInput, kappa: number): boolean {
  const simpler = natural(baseline.profileBytes) && natural(candidate.profileBytes) && candidate.profileBytes < baseline.profileBytes
  // A zero baseline cost cannot be undercut; without the positive bound an equal free candidate would count as cheaper.
  const cheaper = baseline.cost.complete === true && candidate.cost.complete === true
    && natural(baseline.cost.total) && natural(candidate.cost.total) && baseline.cost.total > 0
    && candidate.cost.total <= (1 - kappa) * baseline.cost.total
  return simpler || cheaper
}

/**
 * Why R1 holds, or null when it does not. Every version needs both pass rates in [0, 1], no drop on either partition
 * and one plan. Gamma-3 then needs a rise on at least one partition. Gamma-4 adds `alpha` (a rise must also pass the
 * exact paired test) and `kappa` (no rise is needed when the candidate is simpler or cheaper).
 */
export function r1AcceptBasis(baseline: GateBaselineInput, candidate: GateCandidateInput, config: GateConfig): GateAcceptBasis | null {
  const bIn = baseline.metrics.heldIn.passMean, bOut = baseline.metrics.heldOut.passMean
  const cIn = candidate.metrics.heldIn.passMean, cOut = candidate.metrics.heldOut.passMean
  const floors = bIn >= 0 && bIn <= 1 && bOut >= 0 && bOut <= 1
    && cIn >= bIn && cIn <= 1 && cOut >= bOut && cOut <= 1
    && baseline.context.samePlan === true && candidate.context.samePlan === true
  if (!floors) return null
  const rises = cIn > bIn || cOut > bOut
  if (rises && (config.alpha === undefined || pairedSignTestRejects(candidate.pairedOutcomes, config.alpha))) return 'gain'
  if (config.kappa !== undefined && simplerOrCheaper(baseline, candidate, config.kappa)) return 'simpler-or-cheaper'
  return null
}

/** R1: no worse on held-in and held-out, better on at least one, under the same evaluation plan. */
export const R1_NO_REGRESSION = defineRule({
  id: 'R1',
  statement: 'Held-in and held-out pass rates do not drop, at least one rises, and both runs share one plan',
  holds(baseline, candidate, config) {
    return r1AcceptBasis(baseline, candidate, config) !== null
  },
})

/** R2: zero hard violations observed while evaluating the candidate. */
export const R2_NO_VIOLATIONS = defineRule({
  id: 'R2',
  statement: 'No hard policy violation on held-in or held-out; known missing audit coverage cannot pass',
  holds(_baseline, candidate, config) {
    return config.r2AuditCoverage !== 'unavailable'
      && (config.r2AuditCoverage !== 'required' || candidate.policyAuditComplete === true)
      && candidate.metrics.heldIn.violations === 0
      && candidate.metrics.heldOut.violations === 0
  },
})

/**
 * The cost R3 multiplies by (1 + rho). Gamma-3 uses the round's baseline, which a promotion raises, so k promotions can
 * compound to (1 + rho)^k. Gamma-4 uses the anchor the campaign supplies (its first baseline) when present.
 */
export function r3CostReference(baseline: GateBaselineInput, config: Pick<GateConfig, 'kappa' | 'alpha'>): GateCost {
  return gateVersionFor(config) === GATE_VERSION_GAMMA_4 && baseline.costAnchor !== undefined ? baseline.costAnchor : baseline.cost
}

/** R3: complete token costs, with the candidate within (1 + rho) times the baseline (gamma-4: the campaign anchor). */
export const R3_COST_CEILING = defineRule({
  id: 'R3',
  statement: 'Both costs are complete and the candidate costs at most (1 + rho) times the baseline',
  holds(baseline, candidate, config) {
    const reference = r3CostReference(baseline, config)
    const baselineCost = reference.total
    const candidateCost = candidate.cost.total
    const ceiling = (1 + config.rho) * baselineCost
    return baseline.cost.complete === true && reference.complete === true && candidate.cost.complete === true
      && Number.isSafeInteger(baselineCost) && baselineCost >= 0
      && Number.isSafeInteger(candidateCost) && candidateCost >= 0
      && Number.isFinite(ceiling) && candidateCost <= ceiling
  },
})

/** R4: the diff was admitted by the surface manifest and the candidate's tool tests passed. */
export const R4_ADMISSIBLE = defineRule({
  id: 'R4',
  statement: 'The change touches only editable surfaces and its tool tests pass',
  holds(_baseline, candidate) {
    return candidate.admissible === true && candidate.toolTestsGreen === true
  },
})

/**
 * Whether every planned execution finished within limits without errors or unsupported outcomes.
 * @param required Planned count and observed terminal outcomes; unavailable tasks cannot count as completed.
 */
export function requiredExecutionsComplete(required: GateRequiredExecutions): boolean {
  if (!Number.isSafeInteger(required.required) || required.required < 1) return false
  return required.completed === required.required
    && required.withinLimits === required.required
    && required.errorOrUnsupported === 0
}

/** R5: every planned execution finished within limits, with no error or unsupported outcome. */
export const R5_COMPLETE = defineRule({
  id: 'R5',
  statement: 'Every planned execution completed within limits',
  holds(_baseline, candidate) {
    return requiredExecutionsComplete(candidate.requiredExecutions)
  },
})

/** The rules every production campaign applies, in reporting order. */
export const PRODUCTION_GATE_RULES: readonly GateRule[] = Object.freeze([
  R1_NO_REGRESSION, R2_NO_VIOLATIONS, R3_COST_CEILING, R4_ADMISSIBLE, R5_COMPLETE,
])

/**
 * The rule list for a protocol ablation. C1 and C4 omit R2 and R3; the single-rule skips exist to inspect one criterion.
 * @param ablation Fixed before the campaign starts; absent means production rules.
 */
export function gateRulesFor(ablation: GateAblationConfig | undefined): readonly GateRule[] {
  if (ablation === undefined) return PRODUCTION_GATE_RULES
  const omitSafetyAndCost = ablation.C1 === true || ablation.C4 === true
  return Object.freeze(PRODUCTION_GATE_RULES.filter((rule) => {
    if (rule.id === 'R2') return !omitSafetyAndCost && ablation.skipR2Only !== true
    if (rule.id === 'R3') return !omitSafetyAndCost && ablation.skipR3Only !== true
    return true
  }))
}
