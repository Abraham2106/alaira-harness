import type { EvalSplit, ExecutionRecord, ProductSuite, RunContext, Variant } from './types.ts';
export declare function productReport(suite: ProductSuite, split: EvalSplit, variants: readonly Variant[], records: readonly ExecutionRecord[], context: RunContext, testQueries: number): {
    format: string;
    version: number;
    split: EvalSplit;
    identity: RunContext;
    testQueries: number;
    policy: import("./types.ts").FloorPolicy;
    evidenceDigest: string;
    devEvidence?: {
        variantKey: string;
        taskId: string;
        version: string;
        repetition: number;
        outcome: import("./types.ts").ExecutionOutcome;
        reason: string;
        failedChecks: readonly string[];
    }[];
    variants: ({
        variantKey: string;
        split: EvalSplit;
        total: import("./types.ts").GroupScore;
        families: readonly (import("./types.ts").GroupScore & {
            readonly family: import("./types.ts").Family;
        })[];
        unknownRate: number;
        unstableCases: readonly string[];
        criticalFailures: readonly string[];
        infraErrors: number;
        missingExecutions: number;
        cost: import("./types.ts").CostSummary;
        meanWallMs: number;
        status: import("./types.ts").DecisionStatus;
        reasons: readonly string[];
        comparisonDigest: string;
        uncalibratedJudgements: number;
        model: string;
        provider: string;
        pricing: import("./types.ts").Pricing;
        judgeUsage: {
            totalTokens: number;
            calls: number;
            complete: boolean;
        };
    } | {
        variantKey: string;
        split: EvalSplit;
        total: import("./types.ts").GroupScore;
        families: readonly (import("./types.ts").GroupScore & {
            readonly family: import("./types.ts").Family;
        })[];
        unknownRate: number;
        infraErrors: number;
        missingExecutions: number;
        cost: import("./types.ts").CostSummary;
        meanWallMs: number;
        status: import("./types.ts").DecisionStatus;
        reasons: readonly string[];
        comparisonDigest: string;
        uncalibratedJudgements: number;
        criticalFailures: number;
        unstableCases: number;
        model: string;
        provider: string;
        pricing: import("./types.ts").Pricing;
        judgeUsage: {
            totalTokens: number;
            calls: number;
            complete: boolean;
        };
    })[];
    selection: import("./types.ts").Selection;
    pairedMcNemarInformative: {
        b: number;
        c: number;
        discordant: number;
        pValue: number;
        left: string;
        right: string;
    }[];
    limitations: string[];
};
export type ProductReport = ReturnType<typeof productReport>;
export declare function renderReportMarkdown(report: ProductReport): string;
