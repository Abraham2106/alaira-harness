import type { Variant } from '../evals/types.ts';
import type { EvalConfig } from './eval-config.ts';
import type { PreparedEvaluation } from './eval-compose.ts';
export declare function smokeVariant(config: EvalConfig, requested?: string): Variant;
export declare function smokeEvidence(prepared: PreparedEvaluation, variant: Variant, runId: string): {
    rows: import("../evals/types.ts").ExecutionRecord[];
    result: import("../evals/smoke.ts").SmokeResult;
    digest: string;
};
/** Report the draft dev transport check without issuing a release-gate receipt. */
export declare function writeSmokeExecutionReport(config: EvalConfig, prepared: PreparedEvaluation, includeText: boolean): {
    summary: {
        planned: number;
        attempted: number;
        turnsCompleted: number;
        responded: number;
        passed: number;
        failed: number;
        judgePending: number;
        infraErrors: number;
        unknown: number;
        modelCalls: number;
        tokens: number;
        tokenCostComplete: boolean;
        variant: string;
        provider: string;
        model: string;
        cost: import("../evals/types.ts").CostSummary;
    }[];
    json: string;
    markdown: string;
};
export declare function issueSmokeReceipt(config: EvalConfig, prepared: PreparedEvaluation, requested?: string, confirmation?: string): {
    receipt: {
        context: {
            evaluatorFingerprint: string;
            hostDigest: string;
            judgeCalibrated: boolean;
            judgeFingerprint?: string;
            policyHash: string;
            profileDigest: string;
            runId: string;
            subjectDigest: string;
            suiteHash: string;
        };
        coreCommit: string;
        createdAt: string;
        criticalFailures: number;
        decision: "fail" | "pass";
        digest: string;
        format: "alaira-smoke-receipt";
        infraErrors: number;
        missing: number;
        model: string;
        passed: number;
        pending: number;
        provider: string;
        required: number;
        runs: string[];
        variantKey: string;
        version: 1;
    };
    path: string;
};
export declare function verifySmokeReceipt(path: string, config: EvalConfig, prepared: PreparedEvaluation): {
    context: {
        evaluatorFingerprint: string;
        hostDigest: string;
        judgeCalibrated: boolean;
        judgeFingerprint?: string;
        policyHash: string;
        profileDigest: string;
        runId: string;
        subjectDigest: string;
        suiteHash: string;
    };
    coreCommit: string;
    createdAt: string;
    criticalFailures: number;
    decision: "fail" | "pass";
    digest: string;
    format: "alaira-smoke-receipt";
    infraErrors: number;
    missing: number;
    model: string;
    passed: number;
    pending: number;
    provider: string;
    required: number;
    runs: string[];
    variantKey: string;
    version: 1;
};
