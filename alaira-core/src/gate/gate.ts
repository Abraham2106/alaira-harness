import { createHash } from 'node:crypto'
import { gateDeltas, gateRulesFor, requiredExecutionsComplete, type GateRule } from './rules.ts'

/** Gate implementation version stamped on ledger rows and verification marks. */
export const GATE_VERSION = 'gamma-3'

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

export interface GateBaselineInput {
  readonly cost: { readonly unit: 'tokens'; readonly total: number; readonly complete: boolean }
  readonly metrics: GateHeldMetrics
  readonly context: GatePlanContext
}

export interface GateCandidateInput {
  readonly cost: GateBaselineInput['cost']
  readonly metrics: GateHeldMetrics
  readonly context: GatePlanContext
  readonly admissible: boolean
  readonly toolTestsGreen: boolean
  readonly requiredExecutions: GateRequiredExecutions
  readonly policyAuditComplete?: boolean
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
}

export type GateDecision = 'accept' | 'reject'

export interface GateEvaluationResult {
  readonly decision: GateDecision
  readonly reasonCodes: readonly string[]
  readonly deltas: Readonly<{ heldIn: number; heldOut: number }>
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
  if (rules.length === 0) throw new Error('gate-config: empty rule set')
  const reasonCodes: string[] = rules.filter(rule => !rule.holds(baseline, candidate, config)).map(rule => rule.id)
  if (reasonCodes.includes('R2')) {
    if (config.r2AuditCoverage === 'unavailable') reasonCodes.push('r2-audit-unavailable')
    if (config.r2AuditCoverage === 'required' && candidate.policyAuditComplete !== true) reasonCodes.push('r2-audit-incomplete')
  }
  const deltas = gateDeltas(baseline, candidate)
  return Object.freeze({
    decision: reasonCodes.length === 0 ? 'accept' : 'reject',
    reasonCodes: Object.freeze(reasonCodes),
    deltas: Object.freeze(deltas),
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
