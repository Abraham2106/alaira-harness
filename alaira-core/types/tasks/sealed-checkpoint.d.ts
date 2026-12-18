/** Sealed partition checkpoints isolated from ordinary gate and proposer reads. */
import { type AuditReaderPort, type EvaluationAuthorityPort, type EvaluationRequestPort, type ModelDriverPort, type ModelTokenCost, type TaskEvaluatorPort } from './ports.ts';
import type { TaskCatalog } from './catalog.ts';
import { type TaskPartitionRef, type TaskPartitionSplit } from './partitions.ts';
import { CampaignSuiteError, type PartitionMetricAggregate, type CampaignComparisonIdentity, type CampaignExecutionCounts } from './campaign-evaluator.ts';
import { type OpenSealedBudget } from '../stores/sealed-budget-store.ts';
import type { TaskStatus } from './types.ts';
/** Preregistered checkpoint identity bound to one sealed member digest. */
export interface SealedCheckpointRegistration {
    readonly id: string;
    readonly taskRefDigest: string;
}
export interface SealedCheckpointServiceOptions {
    readonly split: TaskPartitionSplit;
    readonly nSl: number;
    readonly checkpoints: readonly SealedCheckpointRegistration[];
    readonly repetitions: number;
    /** Host-fixed rollback comparison policies, one per preregistered check, when queries may later inform a decision. */
    readonly decisionPolicyDigests?: readonly string[];
}
/** Content-free independent checkpoint receipt; never an ordinary gate input. */
export interface SealedCheckpointResult {
    readonly checkpointId: string;
    /** Exact snapshot revision supplied by the host; absent for standalone task evaluation. */
    readonly profileDigest?: string;
    readonly taskRefDigest: string;
    readonly metrics: PartitionMetricAggregate;
    readonly cost: ModelTokenCost;
    readonly executions: CampaignExecutionCounts;
    readonly comparison: CampaignComparisonIdentity;
    readonly driverVersion: string;
    readonly driverFingerprint: string;
    readonly outcomes: readonly {
        readonly repetition: number;
        readonly status: TaskStatus;
        readonly score: 0 | 1;
    }[];
}
/** Validated observations with digests of their exact receipt bytes, reservation and fixed budget policy. */
export interface StoredSealedCheckpoint {
    readonly result: SealedCheckpointResult;
    readonly receiptDigest: string;
    readonly executionDigest: string;
    readonly policyDigest: string;
}
/** Content-free failure details for a consumed sealed query; never a gate input. */
export interface SealedCheckpointFailureReceipt {
    readonly checkpointId: string;
    readonly taskRefDigest: string;
    readonly profileDigest?: string;
    readonly cost: ModelTokenCost;
    readonly executions: CampaignExecutionCounts;
    readonly comparison: CampaignComparisonIdentity;
    readonly driverVersion: string;
    readonly driverFingerprint: string;
    readonly outcomes: readonly {
        readonly repetition: number;
        readonly status: TaskStatus;
        readonly score: 0 | 1;
    }[];
    readonly failureCode: CampaignSuiteError['code'] | SealedSuiteError['code'] | 'EVALUATION_FAILED';
    readonly interruptedAt?: number;
}
export interface StoredSealedCheckpointFailure {
    readonly failure: SealedCheckpointFailureReceipt;
    readonly receiptDigest: string;
    readonly executionDigest: string;
    readonly policyDigest: string;
}
/** Failed checkpoint retains measured tokens; its durable reservation is not refunded. */
export declare class SealedCheckpointEvaluationError extends Error {
    readonly cost: ModelTokenCost;
    readonly failureReceipt?: SealedCheckpointFailureReceipt | undefined;
    constructor(cause: unknown, cost: ModelTokenCost, failureReceipt?: SealedCheckpointFailureReceipt | undefined);
}
export declare class SealedSuiteError extends Error {
    readonly code: 'SEALED_BUDGET' | 'SEALED_CHECKPOINT' | 'VISIBILITY_DENIED';
    constructor(code: SealedSuiteError['code'], message: string, options?: ErrorOptions);
}
/** Digest used when preregistering a sealed checkpoint for one partition member. */
export declare function sealedTaskRefDigest(ref: TaskPartitionRef): string;
/**
 * Runs sealed tasks only at preregistered checkpoints with a hard query cap.
 * No sealed task bodies are exposed to proposer or ordinary gate readers.
 */
export declare class SealedCheckpointService {
    private readonly catalog;
    private readonly evaluator;
    private readonly audit;
    private readonly budget;
    private readonly checkpointById;
    private readonly options;
    constructor(catalog: TaskCatalog, evaluator: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort>, audit: AuditReaderPort, options: SealedCheckpointServiceOptions, openBudget: OpenSealedBudget);
    /** Close this runner's budget connection; never disposes the borrowed driver or evaluator. */
    close(): void;
    /**
     * Read a completed preregistered query without another model call.
     * @param checkpointId One-use id from this runner's fixed policy.
     * @returns Validated stored observations and their receipt/execution/policy digests.
     */
    readCheckpoint(checkpointId: string): StoredSealedCheckpoint;
    /** Read a failed consumed query without exposing task text or permitting a retry. */
    readFailureReceipt(checkpointId: string): StoredSealedCheckpointFailure;
    /** Numeric-only listing safe for gate configuration; no task definitions. */
    listPreregisteredCheckpoints(): readonly {
        readonly id: string;
        readonly taskRefDigest: string;
    }[];
    /** Require one of the decision policies the host bound into this runner's one-use budget before evaluating. */
    assertDecisionPolicy(digest: string): void;
    /** Proposer and ordinary gate paths cannot enumerate sealed members. */
    exposeSealedTasksToProposer(): never;
    /**
     * Execute one preregistered checkpoint and return aggregates only.
     * @param checkpointId Id from {@link listPreregisteredCheckpoints}.
     * @param driver Borrowed model driver pinned before and after each observed repetition.
     * @param unpinnedRequest Host-selected generation settings and actual profile prompts; only their digest is retained.
     * @param authority Host revocation authority, checked before reserving the one-use query.
     * @param profileDigest Archived snapshot revision observed by the host; standalone task evaluation may omit it.
     * @returns Numeric outcome, observed cost and identities; no task body or trace enters the ordinary cycle.
     */
    runCheckpoint(checkpointId: string, driver: ModelDriverPort, unpinnedRequest: EvaluationRequestPort, authority: EvaluationAuthorityPort, profileDigest?: string): Promise<SealedCheckpointResult>;
    private evaluateCheckpoint;
}
