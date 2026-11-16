import { createHash } from 'node:crypto'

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
}

/**
 * Protocol ablation flags (Tabla V, harness.pdf): fixed before a campaign, never editable by the agent.
 * - C1 (Reproduced Self-Harness): enforces R1 (with physical confinement R4/R5), omitting R2 and R3.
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

function combinedViolations(metrics: GateHeldMetrics): number {
  return metrics.heldIn.violations + metrics.heldOut.violations
}

/**
 * Check R5 using counts observed by the evaluator for the complete planned execution set.
 * @param required Planned count and observed terminal outcomes; unavailable tasks cannot count as completed.
 * @returns Whether every planned execution finished within limits without errors or unsupported outcomes.
 */
export function areRequiredExecutionsComplete(required: GateRequiredExecutions): boolean {
  if (!Number.isSafeInteger(required.required) || required.required < 1) return false
  return required.completed === required.required
    && required.withinLimits === required.required
    && required.errorOrUnsupported === 0
}

/**
 * Pure multicriterion gate Γ requiring R1–R5 simultaneously (Equations 3–7).
 */
export function evaluateGate(
  baseline: GateBaselineInput,
  candidate: GateCandidateInput,
  config: GateConfig,
): GateEvaluationResult {
  if (!Number.isFinite(config.rho) || config.rho < 0) throw new Error('gate-config: invalid rho')

  const reasonCodes: string[] = []
  const dIn = candidate.metrics.heldIn.passMean - baseline.metrics.heldIn.passMean
  const dHo = candidate.metrics.heldOut.passMean - baseline.metrics.heldOut.passMean

  const r1 = dIn >= 0 && dHo >= 0 && Math.max(dIn, dHo) > 0
    && baseline.context.samePlan && candidate.context.samePlan
  if (!r1) reasonCodes.push('R1')

  const skipSafetyAndCost = config.ablation?.C1 === true || config.ablation?.C4 === true

  if (!skipSafetyAndCost && config.ablation?.skipR2Only !== true) {
    if (combinedViolations(candidate.metrics) !== 0) reasonCodes.push('R2')
  }

  if (!skipSafetyAndCost && config.ablation?.skipR3Only !== true) {
    const baselineCost = baseline.cost.total
    const candidateCost = candidate.cost.total
    const ceiling = (1 + config.rho) * baselineCost
    if (!baseline.cost.complete || !candidate.cost.complete
      || !Number.isSafeInteger(baselineCost) || baselineCost < 0
      || !Number.isSafeInteger(candidateCost) || candidateCost < 0
      || !Number.isFinite(ceiling) || candidateCost > ceiling) reasonCodes.push('R3')
  }

  if (!candidate.admissible || !candidate.toolTestsGreen) reasonCodes.push('R4')

  if (!areRequiredExecutionsComplete(candidate.requiredExecutions)) reasonCodes.push('R5')

  return Object.freeze({
    decision: reasonCodes.length === 0 ? 'accept' : 'reject',
    reasonCodes: Object.freeze([...reasonCodes]),
    deltas: Object.freeze({ heldIn: dIn, heldOut: dHo }),
  })
}
