import type { EvidenceStore } from '../stores/evidence-store.ts';
import { type AuditReaderPort, type EvaluationAuthorityPort, type EvaluationRequestPort, type ModelDriverPort, type FinalAnswerSummary, type ModelTokenCost, type TaskEvaluatorPort } from './ports.ts';
import { CampaignSuiteError, normalizeCampaignModelIdentity, type CampaignModelIdentity } from './model-identity.ts';
export { CampaignSuiteError, normalizeCampaignModelIdentity, type CampaignModelIdentity };
import { type PartitionName, type TaskPartitionSplit } from './partitions.ts';
import type { TaskCatalog } from './catalog.ts';
import type { CheckStatus, TaskStatus } from './types.ts';
/** Numeric aggregates compatible with experiment-ledger `PartitionMetrics` (round metrics in, no prompts). */
export interface PartitionMetricAggregate {
    readonly meanP: number;
    readonly cost: number;
    readonly violations: number;
}
export interface PartitionMetricsSnapshot {
    readonly heldIn: PartitionMetricAggregate;
    readonly heldOut: PartitionMetricAggregate;
}
export interface CampaignRoundMetrics {
    readonly cost: ModelTokenCost;
    readonly comparison: CampaignComparisonIdentity;
    /** Actual harness revision evaluated by the host; absent for standalone task aggregation. */
    readonly profileDigest?: string;
    readonly partitionMetrics: PartitionMetricsSnapshot;
    readonly driverVersion: string;
    readonly driverFingerprint: string;
    readonly seeds: Readonly<{
        heldIn: string;
        heldOut: string;
        sealed: string;
    }>;
    readonly totalViolations: number;
}
/** Structured held-in failure trace exposed to a proposer view. */
export interface HeldInFailureTrace {
    /** Bounded public instruction for this failed held-in task; never verifier source or fixtures. */
    readonly taskInstruction?: string;
    readonly taskId: string;
    readonly taskVersion: string;
    readonly repetition: number;
    readonly status: TaskStatus;
    readonly reason?: 'invalid-answer';
    /** Distinct closure mode of an invalid answer, for example the turn ended on progress narration. */
    readonly closureFailure?: 'closed-with-progress-text';
    /** Bounded held-in answer shape; present only with an invalid answer reason. */
    readonly answer?: FinalAnswerSummary;
    readonly detail: string | null;
    readonly checks: readonly {
        readonly id: string;
        readonly status: CheckStatus;
        readonly detail: string | null;
    }[];
}
export interface CampaignPartitionKernelView {
    readonly metrics: PartitionMetricAggregate;
    readonly failureTraces?: readonly HeldInFailureTrace[];
}
/** Observed outcomes for the planned held-in and held-out executions; failures are valid completed tasks. */
export interface CampaignExecutionCounts {
    readonly required: number;
    readonly completed: number;
    readonly withinLimits: number;
    readonly errorOrUnsupported: number;
}
export interface CampaignOutcomeObservations {
    /** Tasks with an observed normal final response closure. */
    readonly executionComplete: number;
    /** Answer categories before the selected protocol decides which outcomes count toward the gate. */
    readonly answerOutcome: Readonly<Record<'pass' | 'fail' | 'invalid' | 'error', number>>;
    /** All planned tasks supplied complete, valid scoped policy receipts. */
    readonly auditCovered: boolean;
}
export type CampaignOutcomeProtocol = 'v1' | 'v2';
/** Content-free progress when a held partition evaluation throws before producing its full result. */
export interface CampaignEvaluationInterruption {
    readonly partition: PartitionName;
    readonly repetition: number;
    readonly executions: CampaignExecutionCounts;
    readonly comparison: CampaignComparisonIdentity;
}
export interface CampaignKernelResult {
    /** Host-only reference to durable per-task observations; omitted for unrecorded standalone evaluations. */
    readonly evaluationId?: string;
    /** Scoped audit and eligible outcomes for every planned task, as required by the gate. */
    readonly policyAuditComplete?: boolean;
    readonly observations?: CampaignOutcomeObservations;
    readonly cost: ModelTokenCost;
    /** Actual evaluation plan, model route and evaluator identity; excludes mutable harness prompts. */
    readonly comparison: CampaignComparisonIdentity;
    /** Counts derived from returned verifier outcomes, never from declared completion. */
    readonly executions: CampaignExecutionCounts;
    /** Effective archived harness revision supplied by the campaign host; absent for standalone task aggregation. */
    readonly profileDigest?: string;
    readonly driverVersion: string;
    readonly driverFingerprint: string;
    readonly seeds: Readonly<{
        heldIn: string;
        heldOut: string;
        sealed: string;
    }>;
    readonly heldIn: CampaignPartitionKernelView;
    readonly heldOut: CampaignPartitionKernelView;
    readonly totalViolations: number;
}
export interface CampaignComparisonIdentity {
    readonly planDigest: string;
    readonly modelDigest: string;
    /** Exact local artifact/manifest identity when the driver can attest it; otherwise provider/route-only. */
    readonly nativeModelIdentity: CampaignModelIdentity;
    readonly evaluatorDigest: string;
}
/** Resolve native model identity without loading weights, then validate the host readback. */
export declare function resolveCampaignModelIdentity(driver: ModelDriverPort, provider: string, model: string, signal?: AbortSignal): Promise<CampaignModelIdentity>;
/** Reject native weight, manifest, runtime or device drift inside one measured checkpoint. */
export declare function assertCampaignModelIdentityPinned(pinned: CampaignModelIdentity, driver: ModelDriverPort, provider: string, model: string, signal?: AbortSignal): Promise<void>;
/** Compare observed identities, partition membership and driver metadata before applying R1. */
export declare function areCampaignsComparable(baseline: CampaignKernelResult, candidate: CampaignKernelResult): boolean;
/** Proposer input: held-in Din traces and aggregates only. */
export interface ProposerCampaignView {
    readonly heldIn: {
        readonly metrics: PartitionMetricAggregate;
        readonly failureTraces: readonly HeldInFailureTrace[];
    };
}
export interface CampaignEvaluatorOptions {
    readonly outcomeProtocol?: CampaignOutcomeProtocol;
    /** Use the scoped per-task policy receipts from a trusted evaluator instead of the legacy audit reader. */
    readonly requireTaskPolicyAudit?: true;
    /** Host opt-in for isolated per-task policy receipts with durable settlement; defaults to one. */
    readonly maxConcurrentTasks?: number;
    /** Optional host experiment, off by default: commit the currently ready group of reservations. */
    readonly groupEvidenceReservations?: true;
    readonly split: TaskPartitionSplit;
    readonly repetitions: number;
    /** Host-only durable observations; never include this store in a proposer projection. */
    readonly evidence?: {
        readonly store: EvidenceStore;
        readonly evaluationId: string;
        readonly profileDigest: string;
    };
}
/** Retains all measured model work before a campaign evaluation failed. */
export declare class CampaignEvaluationError extends Error {
    readonly cost: ModelTokenCost;
    readonly interruption?: CampaignEvaluationInterruption | undefined;
    readonly evaluationId?: string | undefined;
    readonly code: CampaignSuiteError['code'] | 'EVALUATION_FAILED';
    constructor(cause: unknown, cost: ModelTokenCost, interruption?: CampaignEvaluationInterruption | undefined, evaluationId?: string | undefined);
}
/** Pinning digest over stable driver metadata; backend drift fails closed when it changes. */
export declare function driverFingerprint(driver: ModelDriverPort): string;
export declare function driverVersionLabel(driver: ModelDriverPort): string;
/** Wraps {@link TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort>} with r repetitions, driver pinning and visibility projections. */
/** Digest of everything that fixes the evaluation plan; equal plans are comparable. Used by run manifests too. */
export declare function campaignPlanDigest(catalogHash: string, splitsHash: string, repetitions: number, request: EvaluationRequestPort, outcomeProtocol?: CampaignOutcomeProtocol): string;
export declare function campaignEvaluatorDigest(fingerprint: string, outcomeProtocol?: CampaignOutcomeProtocol): string;
export declare class CampaignEvaluator {
    private readonly catalog;
    private readonly evaluator;
    private readonly audit;
    private readonly options;
    constructor(catalog: TaskCatalog, evaluator: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort>, audit: AuditReaderPort, options: CampaignEvaluatorOptions);
    /**
     * Evaluate held-in and held-out partitions under a pinned driver.
     * @param driver Borrowed model driver checked before every repetition.
     * @param request Host-selected generation options reused for each task.
     * @param authority Host revocation signal.
     */
    evaluateHeldPartitions(driver: ModelDriverPort, request: EvaluationRequestPort, authority: EvaluationAuthorityPort, options?: unknown): Promise<CampaignKernelResult>;
    private assertEvaluatorPinned;
    private evaluateMeasured;
    /** Gate and ledger projection with held-in failure traces and held-out aggregates only. */
    toRoundMetrics(result: CampaignKernelResult): CampaignRoundMetrics;
    /** Proposer view: held-in evidence only; held-out and sealed metrics, seeds, bodies and traces stay in the evaluator. */
    toProposerView(result: CampaignKernelResult): ProposerCampaignView;
    /** Fail closed when a proposer requests held-out task membership or traces. */
    assertProposerHeldOutAccess(): never;
    private evaluatePartition;
}
/** Reject proposer inputs containing held-out/sealed information or task bodies. */
export declare function assertProposerSafePayload(value: unknown, path?: string): void;
