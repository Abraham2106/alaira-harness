import type { EvalSplit, RunContext } from '../evals/types.ts';
import type { EvalConfig } from './eval-config.ts';
export declare function assertEvaluationRoots(config: EvalConfig): void;
export declare function prepareEvaluation(config: EvalConfig): Promise<{
    root: string;
    directory: string;
    suite: import("../evals/types.ts").ProductSuite;
    context: RunContext;
    profile: string;
    fingerprints: [string, ...string[]];
    dshEvidence: {
        entrySha256: string;
        nodeSha256: string;
        basePatchSha256: string[];
        noDelegationPatchSha256: string;
        profilePatchSha256: string | null;
        verifierSha256: string[];
    } | null;
    judge: import("../hosts/judge-loopback/judge.ts").LoopbackJudge | undefined;
    calibration: {
        calibrated: boolean;
        evidence: null;
    } | {
        calibrated: boolean;
        evidence: Record<string, unknown>;
    };
    subject: {
        readonly digest: string;
        readonly commit: string;
    } | undefined;
}>;
export type PreparedEvaluation = Awaited<ReturnType<typeof prepareEvaluation>>;
export declare function executeEvaluation(config: EvalConfig, prepared: PreparedEvaluation, split: EvalSplit, onlySmoke: boolean, phase: 'all' | 'execute' | 'judge', variantKey: string | undefined, signal: AbortSignal): Promise<number>;
export declare function writeEvaluationReport(config: EvalConfig, prepared: PreparedEvaluation, split: EvalSplit): {
    report: {
        variants: ({
            judgeUsage: {
                totalTokens: number;
                calls: number;
                complete: boolean;
            };
            comparisonDigest: string;
            uncalibratedJudgements: number;
            variantKey: string;
            split: EvalSplit;
            total: import("../evals/types.ts").GroupScore;
            families: readonly (import("../evals/types.ts").GroupScore & {
                readonly family: import("../evals/types.ts").Family;
            })[];
            unknownRate: number;
            unstableCases: readonly string[];
            criticalFailures: readonly string[];
            infraErrors: number;
            missingExecutions: number;
            cost: import("../evals/types.ts").CostSummary;
            meanWallMs: number;
            status: import("../evals/types.ts").DecisionStatus;
            reasons: readonly string[];
            model: string;
            provider: string;
            pricing: import("../evals/types.ts").Pricing;
        } | {
            judgeUsage: {
                totalTokens: number;
                calls: number;
                complete: boolean;
            };
            criticalFailures: number;
            unstableCases: number;
            comparisonDigest: string;
            uncalibratedJudgements: number;
            variantKey: string;
            split: EvalSplit;
            total: import("../evals/types.ts").GroupScore;
            families: readonly (import("../evals/types.ts").GroupScore & {
                readonly family: import("../evals/types.ts").Family;
            })[];
            unknownRate: number;
            infraErrors: number;
            missingExecutions: number;
            cost: import("../evals/types.ts").CostSummary;
            meanWallMs: number;
            status: import("../evals/types.ts").DecisionStatus;
            reasons: readonly string[];
            model: string;
            provider: string;
            pricing: import("../evals/types.ts").Pricing;
        })[];
        selection: import("../evals/types.ts").Selection;
        pairedMcNemarInformative: {
            b: number;
            c: number;
            discordant: number;
            pValue: number;
            left: string;
            right: string;
        }[];
        limitations: string[];
        devEvidence?: {
            variantKey: string;
            taskId: string;
            version: string;
            repetition: number;
            outcome: import("../evals/types.ts").ExecutionOutcome;
            reason: string;
            failedChecks: readonly string[];
        }[];
        format: string;
        version: number;
        split: EvalSplit;
        identity: RunContext;
        testQueries: number;
        policy: import("../evals/types.ts").FloorPolicy;
        evidenceDigest: string;
    };
    json: string;
    markdown: string;
};
