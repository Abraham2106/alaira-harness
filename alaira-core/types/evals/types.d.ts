import type { ModelMeteringEvidence, ModelTokenCost } from '../tasks/ports.ts';
import type { TaskDefinition } from '../tasks/types.ts';
export declare const FAMILIES: readonly ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8"];
export type Family = (typeof FAMILIES)[number];
export type CaseCategory = 'typical' | 'edge' | 'abstain';
export type EvalSplit = 'dev' | 'test';
export interface JudgeTarget {
    readonly rubricId: string;
    /** RFC 6901 pointer into the JSON answer; absent means the whole text. */
    readonly pointer?: string;
}
/** Sidecar `<name>.case.json`; the task itself stays in `<name>.task.json`. */
export interface ProductCaseMeta {
    readonly format: 'alaira-product-case';
    readonly formatVersion: 1;
    readonly taskId: string;
    readonly taskVersion: string;
    readonly family: Family;
    readonly category: CaseCategory;
    readonly split: EvalSplit;
    /** One failed repetition of a critical case rejects the variant. */
    readonly critical: boolean;
    /** Member of the smoke subset; only allowed with split "dev". */
    readonly smoke: boolean;
    /** Cases from one template share it and must share the split. */
    readonly groupId: string;
    readonly origin: 'authored' | 'real-sanitized';
    readonly status: 'draft' | 'approved';
    readonly author: string;
    /** Human reviewer; required when status is "approved" and different from author. */
    readonly reviewedBy?: string;
    readonly judge?: JudgeTarget;
}
export interface ProductCase {
    readonly meta: ProductCaseMeta;
    readonly task: TaskDefinition;
}
export interface Rubric {
    readonly id: string;
    readonly version: number;
    readonly text: string;
}
export interface ProductSuite {
    readonly cases: readonly ProductCase[];
    readonly rubrics: readonly Rubric[];
    readonly policy: FloorPolicy;
    /** hashValue over ordered manifest hashes, metadata and rubrics (policy excluded). */
    readonly suiteHash: string;
    readonly policyHash: string;
}
export interface Floor {
    readonly floor: number;
    readonly mode: 'point' | 'lower';
}
export interface FamilyFloor extends Floor {
    readonly family: Family;
}
export interface FloorPolicy {
    readonly version: 1;
    readonly status: 'draft' | 'approved';
    readonly approvedBy?: string;
    readonly repetitions: number;
    readonly total: Floor;
    readonly families: readonly FamilyFloor[];
    readonly maxUnknownRate: number;
    /** Minimum passed cases in the smoke subset. */
    readonly smokeMinPassed: number;
}
export type Pricing = {
    readonly kind: 'api';
    readonly currency: string;
    readonly inputPerMTok: number;
    readonly outputPerMTok: number;
    readonly asOf: string;
    readonly source: string;
} | {
    readonly kind: 'local';
    readonly currency?: string;
    readonly perHour?: number;
};
export interface Variant {
    readonly key: string;
    readonly provider: string;
    readonly model: string;
    readonly maxTokens?: number;
    readonly pricing: Pricing;
}
export type ExecutionOutcome = 'pass' | 'fail' | 'unknown' | 'infra_error';
export interface JudgeVerdict {
    readonly verdict: 'correct' | 'incorrect' | 'unknown';
    readonly explanation: string;
}
export interface ExecutionKey {
    readonly runId: string;
    readonly variantKey: string;
    readonly taskId: string;
    readonly taskVersion: string;
    /** 1-based. */
    readonly repetition: number;
}
export interface ExecutionRecord {
    readonly key: ExecutionKey;
    readonly outcome: ExecutionOutcome;
    /** Stable code from doc 03 §2, never model text. */
    readonly reason: string;
    readonly failedChecks: readonly string[];
    readonly wallMs: number;
    readonly cost: ModelTokenCost;
    readonly metering?: ModelMeteringEvidence;
    readonly usage?: {
        readonly inputTokens: number;
        readonly outputTokens: number;
    };
    /** Provider-reported USD billed for this execution, when available. */
    readonly billedUsd?: number;
    readonly artifactHash?: string;
    readonly judge?: JudgeVerdict;
    readonly judgeCost?: ModelTokenCost;
    /** Known USD charged for judge calls, including partial amounts. */
    readonly judgeBilledUsd?: number;
    readonly judgeBillingComplete?: boolean;
    /** Attempts abandoned by a crash; greater than 0 makes the run cost incomplete. */
    readonly abandonedAttempts: number;
}
export interface Interval {
    readonly lower: number;
    readonly upper: number;
}
export interface GroupScore {
    readonly cases: number;
    readonly executions: number;
    /** Mean over cases of each case's pass fraction. */
    readonly rate: number;
    readonly interval: Interval;
}
export type CostUnit = 'seconds' | string;
export interface CostSummary {
    readonly unit: CostUnit;
    readonly total: number;
    readonly completed: number;
    /** Null when cost is incomplete or nothing completed. */
    readonly perCompleted: number | null;
    readonly complete: boolean;
    /** Cost basis for API pricing in USD; absent for other pricing currencies and local cost. */
    readonly basis?: 'reported' | 'estimated' | 'mixed';
}
export type DecisionStatus = 'eligible' | 'provisional' | 'rejected' | 'incomplete';
export interface VariantReport {
    readonly variantKey: string;
    readonly split: EvalSplit;
    readonly total: GroupScore;
    readonly families: readonly (GroupScore & {
        readonly family: Family;
    })[];
    readonly unknownRate: number;
    readonly unstableCases: readonly string[];
    readonly criticalFailures: readonly string[];
    readonly infraErrors: number;
    readonly missingExecutions: number;
    readonly cost: CostSummary;
    readonly meanWallMs: number;
    readonly status: DecisionStatus;
    readonly reasons: readonly string[];
}
export interface Selection {
    readonly status: 'selected' | 'none' | 'incomparable';
    readonly variantKey?: string;
    readonly reasons: readonly string[];
}
export interface RunContext {
    readonly runId: string;
    readonly suiteHash: string;
    readonly policyHash: string;
    readonly subjectDigest: string;
    readonly profileDigest: string;
    readonly evaluatorFingerprint: string;
    readonly hostDigest: string;
    readonly judgeFingerprint?: string;
    readonly judgeCalibrated: boolean;
}
