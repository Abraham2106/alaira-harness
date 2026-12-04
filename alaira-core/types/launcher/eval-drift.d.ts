import { type DriftPoint } from '../evals/drift.ts';
import type { EvalConfig } from './eval-config.ts';
import type { PreparedEvaluation } from './eval-compose.ts';
/** Fixed-night canary. Population and judge identity are held constant across model/profile changes. */
export declare function recordCanary(prepared: PreparedEvaluation, config: EvalConfig, date: string, runId: string, variantKey?: string): {
    path: string;
    point: DriftPoint;
    evidenceDigest: string;
    assessment: import("../evals/drift.ts").DriftAssessment;
    inserted: boolean;
    emitted: boolean;
};
