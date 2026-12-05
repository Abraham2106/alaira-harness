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
        cost: import("../evals/types.ts").CostSummary;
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
    }[];
    json: string;
    markdown: string;
};
export declare function issueSmokeReceipt(config: EvalConfig, prepared: PreparedEvaluation, requested?: string, confirmation?: string): {
    receipt: {
        required: number;
        format: "alaira-smoke-receipt";
        passed: number;
        digest: string;
        version: 1;
        createdAt: string;
        coreCommit: string;
        context: {
            profileDigest: string;
            runId: string;
            suiteHash: string;
            policyHash: string;
            subjectDigest: string;
            evaluatorFingerprint: string;
            hostDigest: string;
            judgeCalibrated: boolean;
            judgeFingerprint?: string;
        };
        variantKey: string;
        provider: string;
        model: string;
        criticalFailures: number;
        infraErrors: number;
        missing: number;
        pending: number;
        runs: string[];
        decision: "pass" | "fail";
    };
    path: string;
};
export declare function verifySmokeReceipt(path: string, config: EvalConfig, prepared: PreparedEvaluation): {
    required: number;
    format: "alaira-smoke-receipt";
    passed: number;
    digest: string;
    version: 1;
    createdAt: string;
    coreCommit: string;
    context: {
        profileDigest: string;
        runId: string;
        suiteHash: string;
        policyHash: string;
        subjectDigest: string;
        evaluatorFingerprint: string;
        hostDigest: string;
        judgeCalibrated: boolean;
        judgeFingerprint?: string;
    };
    variantKey: string;
    provider: string;
    model: string;
    criticalFailures: number;
    infraErrors: number;
    missing: number;
    pending: number;
    runs: string[];
    decision: "pass" | "fail";
};
