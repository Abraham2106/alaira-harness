/** Draft execution evidence only; this does not issue or verify a release receipt. */
export type SmokeCaseStatus = 'not-run' | 'passed' | 'failed' | 'judge-pending' | 'infrastructure-error' | 'unknown';
export declare function smokeCaseStatus(outcome: unknown, reason: unknown): SmokeCaseStatus;
interface CaseEvidence {
    readonly status: SmokeCaseStatus;
    readonly turnCompleted: boolean;
    readonly responded: boolean;
    readonly tokens: number | null;
    readonly modelCalls: number | null;
    readonly costComplete: boolean | null;
}
export interface SmokeExecutionTotals {
    readonly planned: number;
    readonly attempted: number;
    readonly turnsCompleted: number;
    readonly responded: number;
    readonly passed: number;
    readonly failed: number;
    readonly judgePending: number;
    readonly infraErrors: number;
    readonly unknown: number;
    readonly modelCalls: number;
    readonly tokens: number;
    /** Subject token evidence only; this is not provider billing or judge cost. */
    readonly tokenCostComplete: boolean;
}
export declare function summarizeSmokeDetails(cases: readonly CaseEvidence[]): SmokeExecutionTotals;
/** Reconcile a report locally, returning only allowlisted aggregate counts and subject-metering completeness. */
export declare function verifySmokeExecutionReport(raw: unknown): readonly SmokeExecutionTotals[];
export {};
