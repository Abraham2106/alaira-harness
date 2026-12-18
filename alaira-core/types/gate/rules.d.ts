/**
 * Acceptance rules R1–R5 as independent objects (ADR-D10). The production list is a constant of the core and is not
 * an editable surface; an ablation is a different list, chosen before a campaign and recorded in its plan.
 */
import type { GateAblationConfig, GateAcceptBasis, GateBaselineInput, GateCandidateInput, GateConfig, GateCost, GateRequiredExecutions } from './gate.ts';
export type GateRuleId = 'R1' | 'R2' | 'R3' | 'R4' | 'R5';
export interface GateRule {
    readonly id: GateRuleId;
    /** One-line statement of what the rule requires, shown in reports. */
    readonly statement: string;
    /** True when the candidate satisfies the rule. Pure: no I/O, no clock. */
    holds(baseline: GateBaselineInput, candidate: GateCandidateInput, config: GateConfig): boolean;
}
/** Pass-rate changes of the candidate against the baseline. */
export declare function gateDeltas(baseline: GateBaselineInput, candidate: GateCandidateInput): {
    heldIn: number;
    heldOut: number;
};
/**
 * Why R1 holds, or null when it does not. Every version needs both pass rates in [0, 1], no drop on either partition
 * and one plan. Gamma-3 then needs a rise on at least one partition. Gamma-4 adds `alpha` (a rise must also pass the
 * exact paired test) and `kappa` (no rise is needed when the candidate is simpler or cheaper).
 */
export declare function r1AcceptBasis(baseline: GateBaselineInput, candidate: GateCandidateInput, config: GateConfig): GateAcceptBasis | null;
/** R1: no worse on held-in and held-out, better on at least one, under the same evaluation plan. */
export declare const R1_NO_REGRESSION: GateRule;
/** R2: zero hard violations observed while evaluating the candidate. */
export declare const R2_NO_VIOLATIONS: GateRule;
/**
 * The cost R3 multiplies by (1 + rho). Gamma-3 uses the round's baseline, which a promotion raises, so k promotions can
 * compound to (1 + rho)^k. Gamma-4 uses the anchor the campaign supplies (its first baseline) when present.
 */
export declare function r3CostReference(baseline: GateBaselineInput, config: Pick<GateConfig, 'kappa' | 'alpha'>): GateCost;
/** R3: complete token costs, with the candidate within (1 + rho) times the baseline (gamma-4: the campaign anchor). */
export declare const R3_COST_CEILING: GateRule;
/** R4: the diff was admitted by the surface manifest and the candidate's tool tests passed. */
export declare const R4_ADMISSIBLE: GateRule;
/**
 * Whether every planned execution finished within limits without errors or unsupported outcomes.
 * @param required Planned count and observed terminal outcomes; unavailable tasks cannot count as completed.
 */
export declare function requiredExecutionsComplete(required: GateRequiredExecutions): boolean;
/** R5: every planned execution finished within limits, with no error or unsupported outcome. */
export declare const R5_COMPLETE: GateRule;
/** The rules every production campaign applies, in reporting order. */
export declare const PRODUCTION_GATE_RULES: readonly GateRule[];
/**
 * The rule list for a protocol ablation. C1 and C4 omit R2 and R3; the single-rule skips exist to inspect one criterion.
 * @param ablation Fixed before the campaign starts; absent means production rules.
 */
export declare function gateRulesFor(ablation: GateAblationConfig | undefined): readonly GateRule[];
