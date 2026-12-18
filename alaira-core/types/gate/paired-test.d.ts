/**
 * Exact one-sided paired sign test for the gamma-4 `alpha` option (the exact McNemar test).
 *
 * Why this test: every planned held-in and held-out execution runs once on the baseline and once on the candidate with
 * the same task, repetition and seed, so the outcomes are paired pass/fail data. Concordant pairs say nothing about
 * the difference. Under no effect a discordant pair is equally likely to favour either side, so the improved count is
 * Binomial(discordant, 1/2). The exact tail stays valid at the small task counts a campaign uses, where a normal
 * approximation does not; it needs no randomness; and it is one-sided because R1 only promotes improvements. Without
 * randomisation it is conservative: the chance of accepting a gain with no true effect is at most alpha.
 * `protocol/stats.ts` keeps the two-sided floating-point McNemar for reports; a gate decision needs the one-sided tail
 * compared exactly, and the gate cannot import `protocol`, which depends on it. Pure: no I/O and no clock.
 */
export interface GatePairedOutcomes {
    /** Executions that failed on the baseline and passed on the candidate. */
    readonly improved: number;
    /** Executions that passed on the baseline and failed on the candidate. */
    readonly worsened: number;
}
/** Largest discordant count whose exact tail is computed; a larger input cannot establish a gain. */
export declare const MAX_DISCORDANT_PAIRS = 10000;
/** The counts when both are safe naturals within {@link MAX_DISCORDANT_PAIRS}, otherwise undefined. */
export declare function validatePairedOutcomes(value: unknown): GatePairedOutcomes | undefined;
/** One-sided p-value P(X >= improved), X ~ Binomial(improved + worsened, 1/2), rounded down to 2^-60, for reports. */
export declare function pairedSignTestPValue(outcomes: GatePairedOutcomes): number;
/**
 * Whether the exact p-value is strictly below alpha, compared as exact rationals so no rounding decides a boundary.
 * Missing or invalid outcomes never establish a gain.
 */
export declare function pairedSignTestRejects(outcomes: GatePairedOutcomes | undefined, alpha: number): boolean;
/** One planned execution's outcome as the trusted host recorded it. */
export interface GateTaskOutcome {
    readonly partition: string;
    readonly taskId: string;
    readonly taskVersion: string;
    readonly repetition: number;
    readonly passed: boolean;
}
/**
 * Match baseline and candidate executions one to one by partition, task, version and repetition. A duplicate or an
 * unmatched execution on either side makes the pairing unavailable rather than partial.
 */
export declare function pairTaskOutcomes(baseline: readonly GateTaskOutcome[], candidate: readonly GateTaskOutcome[]): GatePairedOutcomes | undefined;
