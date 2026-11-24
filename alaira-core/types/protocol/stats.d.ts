/** Paired statistics (Section VIII.E; Miller 2024 arXiv:2411.00640). */
export interface PairedTaskOutcome {
    readonly taskId: string;
    readonly baseline: 0 | 1;
    readonly treatment: 0 | 1;
}
export declare function pairedTaskDifferences(outcomes: readonly PairedTaskOutcome[]): readonly number[];
export interface BootstrapCiOptions {
    readonly seed: string;
    readonly resamples: number;
    /** Two-sided tail mass; default 0.05 → 95% interval. */
    readonly alpha?: number;
}
export interface BootstrapConfidenceInterval {
    readonly mean: number;
    readonly lower: number;
    readonly upper: number;
    readonly resamples: number;
}
/** Deterministic seeded percentile bootstrap on paired task-level differences. */
export declare function pairedBootstrapConfidenceInterval(differences: readonly number[], options: BootstrapCiOptions): BootstrapConfidenceInterval;
export interface McNemarResult {
    readonly b: number;
    readonly c: number;
    readonly discordant: number;
    readonly pValue: number;
}
/**
 * Exact two-sided McNemar test on discordant pairs:
 * $b$ = baseline fail / treatment pass; $c$ = baseline pass / treatment fail.
 */
export declare function exactMcNemarTest(outcomes: readonly PairedTaskOutcome[]): McNemarResult;
export interface HolmAdjustmentResult {
    readonly adjusted: readonly number[];
    readonly order: readonly number[];
}
/** Holm–Bonferroni step-down adjusted p-values in the original comparison order. */
export declare function holmBonferroniStepDown(pValues: readonly number[]): HolmAdjustmentResult;
