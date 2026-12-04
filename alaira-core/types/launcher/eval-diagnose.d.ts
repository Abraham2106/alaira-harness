import type { EvalConfig } from './eval-config.ts';
import type { PreparedEvaluation } from './eval-compose.ts';
export declare function developmentDiagnosis(config: EvalConfig, prepared: PreparedEvaluation, requestedVariant?: string, previous?: string): {
    groups: readonly import("../evals/diagnosis.ts").DiagnosisGroup[];
    comparisons: readonly import("../evals/diagnosis.ts").CaseComparison[];
    worsening: readonly import("../evals/diagnosis.ts").CaseComparison[];
    improving: readonly import("../evals/diagnosis.ts").CaseComparison[];
    hypothesisTemplate: string;
    variant: string;
    runId: string;
    previous: string | null;
};
