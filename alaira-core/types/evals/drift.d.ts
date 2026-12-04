export type DriftSeries = 'canary' | 'live';
export interface DriftPoint {
    readonly date: string;
    readonly series: DriftSeries;
    readonly passed: number;
    /** Denominator includes pass, fail and unknown outcomes. */
    readonly graded: number;
    readonly unknown: number;
    /** Digest of judge, rubric, suite and series; model/profile are intentionally excluded. */
    readonly contextDigest: string;
    /** Report metadata excluded from history matching so canary model/profile drift remains visible. */
    readonly modelDigest?: string;
    readonly profileDigest?: string;
}
export type DriftAlert = 'drift' | 'unknown-high';
export type DriftStatus = 'insufficient-sample' | 'warming-up' | 'alert' | 'stable';
export interface DriftAssessment {
    readonly status: DriftStatus;
    readonly rate: number;
    readonly threshold: number | null;
    readonly mean: number | null;
    readonly standardDeviation: number | null;
    readonly historyPoints: number;
    readonly unknownHigh: boolean;
    readonly alerts: readonly DriftAlert[];
}
/** Compare a nightly point with its latest 14 valid, earlier points in the same context. */
export declare function assessDrift(history: readonly DriftPoint[], point: DriftPoint): DriftAssessment;
