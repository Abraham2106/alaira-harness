import type { ExecutionRecord, ProductSuite } from './types.ts';
export type SmokeDecision = 'pass' | 'fail';
export type SmokeFailureReason = 'missing-executions' | 'critical-failures' | 'infra-errors' | 'judge-pending' | 'below-smoke-minimum';
export interface SmokeOptions {
    /** Whether the configured judge has a current passing calibration record. */
    readonly judgeCalibrated: boolean;
}
/** Content-free summary for the fixed ten-case dev smoke; contains no case identifiers or answer text. */
export interface SmokeResult {
    readonly decision: SmokeDecision;
    readonly planned: 10;
    readonly executed: number;
    readonly missingExecutions: number;
    /** Passes that are safe to count; uncalibrated judged outcomes are excluded. */
    readonly passed: number;
    readonly required: number;
    readonly criticalFailures: number;
    readonly infraErrors: number;
    readonly judgePending: number;
    readonly uncalibratedJudged: number;
    readonly reasons: readonly SmokeFailureReason[];
}
/** Evaluate only the fixed 10-case dev smoke at repetition 1. */
export declare function evaluateSmoke(suite: ProductSuite, records: readonly ExecutionRecord[], options: SmokeOptions): SmokeResult;
