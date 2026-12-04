import type { ExecutionRecord, GroupScore, Interval } from './types.ts';
/** Wilson score interval over independent cases, allowing a fractional mean rate. */
export declare function wilsonInterval(rate: number, cases: number, z?: number): Interval;
export interface PlannedCase {
    readonly caseKey: string;
    readonly repetitions: number;
}
/** Mean of per-case pass fractions; absent planned executions count as failures. */
export declare function scoreGroup(records: readonly ExecutionRecord[], planned: readonly PlannedCase[]): GroupScore;
