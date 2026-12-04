import { LoopbackJudge } from '../hosts/judge-loopback/judge.ts';
import type { PreparedEvaluation } from './eval-compose.ts';
import type { EvalConfig } from './eval-config.ts';
import type { ProductSuite } from '../evals/types.ts';
export declare function createJudge(config: EvalConfig, fingerprints: readonly string[]): LoopbackJudge | undefined;
export declare function loadCalibration(config: EvalConfig, judge: LoopbackJudge | undefined, suite: ProductSuite): {
    calibrated: boolean;
    evidence: null;
} | {
    calibrated: boolean;
    evidence: Record<string, unknown>;
};
export declare function usingJudge<T>(config: EvalConfig, prepared: PreparedEvaluation, signal: AbortSignal, operation: () => Promise<T>): Promise<T>;
export declare function runCalibration(config: EvalConfig, prepared: PreparedEvaluation, labelsPath: string, signal: AbortSignal): Promise<{
    record: import("../evals/calibration.ts").CalibrationRecord;
    path: string;
}>;
