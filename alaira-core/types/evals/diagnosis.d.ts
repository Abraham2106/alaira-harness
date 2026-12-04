import { type Family, type ProductCase, type ProductSuite } from './types.ts';
import type { ExecutionRecord } from './types.ts';
export interface DiagnosisGroup {
    readonly family: Family;
    readonly category: ProductCase['meta']['category'];
    readonly reason: string;
    readonly failedChecks: readonly string[];
    readonly executions: number;
    readonly cases: readonly string[];
}
export type CaseChangeDirection = 'improved' | 'worsened' | 'unchanged';
export interface CaseComparison {
    readonly caseKey: string;
    readonly family: Family;
    readonly category: ProductCase['meta']['category'];
    readonly previousPassRate: number;
    readonly currentPassRate: number;
    readonly previousExecutions: number;
    readonly currentExecutions: number;
    readonly direction: CaseChangeDirection;
}
export interface Diagnosis {
    /** Non-pass dev observations grouped by family, category, reason and failed checks. */
    readonly groups: readonly DiagnosisGroup[];
    /** Comparisons for dev cases observed in both runs, sorted by case key. */
    readonly comparisons: readonly CaseComparison[];
    readonly worsening: readonly CaseComparison[];
    readonly improving: readonly CaseComparison[];
    readonly hypothesisTemplate: string;
}
export interface EscalationOptions {
    readonly rounds: number;
    readonly minGain: number;
    readonly floor: number;
}
/** Produce deterministic, dev-only failure groups and optional per-case run comparisons. */
export declare function diagnose(suite: ProductSuite, records: readonly ExecutionRecord[], previousRecords?: readonly ExecutionRecord[]): Diagnosis;
/** Determine whether recent dev accuracy has plateaued below the configured floor. */
export declare function shouldEscalate(history: readonly number[], options: EscalationOptions): boolean;
