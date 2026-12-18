import { createHash } from 'node:crypto'
import { gateDeltas, gateRulesFor, r1AcceptBasis, r3CostReference, requiredExecutionsComplete, type GateRule } from './rules.ts'
import { validatePairedOutcomes, type GatePairedOutcomes } from './paired-test.ts'
import { GATE_VERSION, gateVersionFor } from './version.ts'

export {
  GATE_VERSION, GATE_VERSION_GAMMA_4, READABLE_GATE_VERSIONS, gateVersionFor, isReadableGateVersion, type GateVersion,
} from './version.ts'

/** Per-partition aggregates aligned with experiment-ledger {@link PartitionMetrics} fields. */
export interface PartitionCampaignMetrics {
  readonly passMean: number
  readonly costMean: number
  readonly violations: number
}

export interface GateHeldMetrics {
  readonly heldIn: PartitionCampaignMetrics
  readonly heldOut: PartitionCampaignMetrics
}

export interface GatePlanContext {
  /** Same suite, splits, repetitions and evaluation plan as baseline. */
  readonly samePlan: boolean
}

export interface GateRequiredExecutions {
  readonly required: number
  readonly completed: number
  readonly withinLimits: number
  readonly errorOrUnsupported: number
}

export interface GateCost {
  readonly unit: 'tokens'
  readonly total: number
  readonly complete: boolean
}

export interface GateBaselineInput {
  readonly cost: GateCost
  readonly metrics: GateHeldMetrics
  readonly context: GatePlanContext
  /** Gamma-4: byte size of the stored baseline profile, summed by the trusted host over its archived artifacts. */
  readonly profileBytes?: number
  /** Gamma-4: R3 reference cost, the campaign's first baseline, so successive promotions cannot compound the ceiling. */
  readonly costAnchor?: GateCost
}

export interface GateCandidateInput {
  readonly cost: GateCost
  readonly metrics: GateHeldMetrics
  readonly context: GatePlanContext
  readonly admissible: boolean
  readonly toolTestsGreen: boolean
  readonly requiredExecutions: GateRequiredExecutions
  readonly policyAuditComplete?: boolean
  /** Gamma-4: byte size of the stored candidate profile, computed like the baseline's and never taken from a proposer. */
  readonly profileBytes?: number
  /** Gamma-4 with `alpha`: per-task outcome pairs against the baseline, supplied by the trusted evaluator host. */
  readonly pairedOutcomes?: GatePairedOutcomes
}

/**
 * Protocol ablation flags (Tabla V, harness.pdf): fixed before a campaign, never editable by the agent.
 * - C1 adapted: promotion uses R1, R4 and R5; omits R2 and R3. This does not attest runtime confinement.
 * - C4 (Without safety and cost criteria): enforces only R1, R4, R5, omitting R2 and R3.
 */
export interface GateAblationConfig {
  readonly C1?: boolean
  readonly C4?: boolean
  /** Fine-grained test overrides when inspecting a single criterion. */
  readonly skipR2Only?: boolean
  readonly skipR3Only?: boolean
}

export interface GateConfig {
  readonly rho: number
  readonly ablation?: GateAblationConfig
  /** Set by the trusted launcher, never by a candidate or an SDK notification. */
  readonly r2AuditCoverage?: 'unavailable' | 'required'
  /**
   * Opt-in (gamma-4), preregistered, 0 < kappa < 1. R1 also accepts a candidate whose pass rates do not drop when its
   * stored profile is strictly smaller, or when both costs are complete and it costs at most (1 - kappa) times the baseline.
   */
  readonly kappa?: number
  /**
   * Opt-in (gamma-4), preregistered, 0 < alpha < 1. A pass-rate gain also needs the exact one-sided paired sign test on
   * per-task outcomes to give p < alpha; without paired outcomes a gain cannot be the acceptance basis. Core-only: the
   * campaign refuses it without `hooks.pairedOutcomes`, which no built-in launcher host supplies yet.
   */
  readonly alpha?: number
}

export type GateDecision = 'accept' | 'reject'

/** Why gamma-4 R1 held: a pass-rate gain, or equal-or-better pass rates with a smaller profile or a lower cost. */
export type GateAcceptBasis = 'gain' | 'simpler-or-cheaper'

/** Token cost as a gamma-4 decision recorded it. */
export interface GateCostEvidence {
  readonly total: number
  readonly complete: boolean
}

/**
 * The cost and size inputs of one gamma-4 decision, recorded so a resumed round or an auditor can replay it. Pass rates
 * are already in the ledger row and the journal; this adds what a gamma-3 row never needed.
 */
export interface GateDecisionEvidence {
  readonly baselineCost: GateCostEvidence
  readonly candidateCost: GateCostEvidence
  /** The R3 reference actually applied. */
  readonly costAnchor: GateCostEvidence
  readonly baselineProfileBytes?: number
  readonly candidateProfileBytes?: number
  /** Discordant task pairs, present only when `alpha` is configured and outcomes were supplied. */
  readonly pairedOutcomes?: GatePairedOutcomes
}

export interface GateEvaluationResult {
  readonly decision: GateDecision
  readonly reasonCodes: readonly string[]
  readonly deltas: Readonly<{ heldIn: number; heldOut: number }>
  /** Gamma-4 acceptances only. */
  readonly acceptBasis?: GateAcceptBasis
  /** Gamma-4 decisions only; gamma-3 results keep their original three fields. */
  readonly evidence?: GateDecisionEvidence
}

/** Map ledger/task-suite partition metrics into gate inputs. */
export function metricsFromPartitionSnapshot(snapshot: {
  readonly heldIn: { readonly meanP: number; readonly cost: number; readonly violations: number }
  readonly heldOut: { readonly meanP: number; readonly cost: number; readonly violations: number }
}): GateHeldMetrics {
  return Object.freeze({
    heldIn: Object.freeze({
      passMean: snapshot.heldIn.meanP,
      costMean: snapshot.heldIn.cost,
      violations: snapshot.heldIn.violations,
    }),
    heldOut: Object.freeze({
      passMean: snapshot.heldOut.meanP,
      costMean: snapshot.heldOut.cost,
      violations: snapshot.heldOut.violations,
    }),
  })
}

/** Canonical SHA-256 over held-in ∪ held-out aggregates for verification marks. */
export function canonicalCampaignMetricsDigest(metrics: GateHeldMetrics): string {
  return createHash('sha256').update(JSON.stringify({
    heldIn: { meanP: metrics.heldIn.passMean, cost: metrics.heldIn.costMean, violations: metrics.heldIn.violations },
    heldOut: { meanP: metrics.heldOut.passMean, cost: metrics.heldOut.costMean, violations: metrics.heldOut.violations },
  })).digest('hex')
}

/** Check R5 using counts observed by the evaluator for the complete planned execution set. */
export const areRequiredExecutionsComplete = requiredExecutionsComplete

/**
 * Apply an explicit rule list. The decision is `accept` only when every rule holds; reason codes list the rules that
 * failed, in list order.
 */
export function evaluateGateRules(
  rules: readonly GateRule[],
  baseline: GateBaselineInput,
  candidate: GateCandidateInput,
  config: GateConfig,
): GateEvaluationResult {
  if (!Number.isFinite(config.rho) || config.rho < 0) throw new Error('gate-config: invalid rho')
  if (config.kappa !== undefined && !isOpenUnitInterval(config.kappa)) throw new Error('gate-config: invalid kappa')
  if (config.alpha !== undefined && !isOpenUnitInterval(config.alpha)) throw new Error('gate-config: invalid alpha')
  if (rules.length === 0) throw new Error('gate-config: empty rule set')
  const reasonCodes: string[] = rules.filter(rule => !rule.holds(baseline, candidate, config)).map(rule => rule.id)
  if (reasonCodes.includes('R2')) {
    if (config.r2AuditCoverage === 'unavailable') reasonCodes.push('r2-audit-unavailable')
    if (config.r2AuditCoverage === 'required' && candidate.policyAuditComplete !== true) reasonCodes.push('r2-audit-incomplete')
  }
  const deltas = gateDeltas(baseline, candidate)
  const decision: GateDecision = reasonCodes.length === 0 ? 'accept' : 'reject'
  if (gateVersionFor(config) === GATE_VERSION) {
    return Object.freeze({ decision, reasonCodes: Object.freeze(reasonCodes), deltas: Object.freeze(deltas) })
  }
  const basis = decision === 'accept' && rules.some(rule => rule.id === 'R1') ? r1AcceptBasis(baseline, candidate, config) : null
  return Object.freeze({
    decision,
    reasonCodes: Object.freeze(reasonCodes),
    deltas: Object.freeze(deltas),
    ...(basis === null ? {} : { acceptBasis: basis }),
    evidence: decisionEvidence(baseline, candidate, config),
  })
}

function isOpenUnitInterval(value: number): boolean {
  return Number.isFinite(value) && value > 0 && value < 1
}

function costEvidence(cost: GateCost): GateCostEvidence {
  return Object.freeze({ total: cost.total, complete: cost.complete })
}

function decisionEvidence(baseline: GateBaselineInput, candidate: GateCandidateInput, config: GateConfig): GateDecisionEvidence {
  const paired = config.alpha === undefined || candidate.pairedOutcomes === undefined ? undefined
    : validatePairedOutcomes(candidate.pairedOutcomes)
  return Object.freeze({
    baselineCost: costEvidence(baseline.cost),
    candidateCost: costEvidence(candidate.cost),
    costAnchor: costEvidence(r3CostReference(baseline, config)),
    ...(baseline.profileBytes === undefined ? {} : { baselineProfileBytes: baseline.profileBytes }),
    ...(candidate.profileBytes === undefined ? {} : { candidateProfileBytes: candidate.profileBytes }),
    ...(paired === undefined ? {} : { pairedOutcomes: Object.freeze({ improved: paired.improved, worsened: paired.worsened }) }),
  })
}

/**
 * Multicriterion gate requiring R1–R5 simultaneously (Equations 3–7), or the ablation list named in `config`.
 */
export function evaluateGate(
  baseline: GateBaselineInput,
  candidate: GateCandidateInput,
  config: GateConfig,
): GateEvaluationResult {
  return evaluateGateRules(gateRulesFor(config.ablation), baseline, candidate, config)
}
