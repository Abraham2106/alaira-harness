/** Kernel-owned, content-free write-ahead evidence for observed task evaluations. */
import type { EvidenceSettlement, EvidenceStore, InvalidAnswerEvidence } from '../stores/evidence-store.ts';
import type { ModelTokenCost, TaskPolicyAudit } from './ports.ts';
import type { CampaignComparisonIdentity } from './campaign-evaluator.ts';
import type { TaskStatus } from './types.ts';
export interface CampaignEvidenceKey {
    readonly evaluationId: string;
    readonly partition: 'heldIn' | 'heldOut' | 'sealed';
    readonly taskId: string;
    readonly taskVersion: string;
    readonly repetition: number;
    readonly seed: number | null;
    readonly profileDigest: string;
    readonly comparison: Pick<CampaignComparisonIdentity, 'planDigest' | 'modelDigest' | 'evaluatorDigest'>;
}
export interface CampaignEvidenceRow {
    readonly key: CampaignEvidenceKey;
    readonly state: 'reserved' | 'completed' | 'failed';
    readonly status: TaskStatus | null;
    readonly cost: ModelTokenCost | null;
    readonly usage: {
        readonly inputTokens: number;
        readonly outputTokens: number;
    } | null;
    /** Host observation from this task's session; absent for legacy rows and unavailable receipts. */
    readonly policyAudit?: TaskPolicyAudit;
    readonly invalidAnswer?: InvalidAnswerEvidence;
}
export declare class CampaignEvidenceStore implements EvidenceStore {
    private readonly db;
    private readonly reserveRow;
    private readonly settleRow;
    private readonly rowsForEvaluation;
    constructor(path: string);
    /** Durable reservation must precede inference. Existing rows, including failures, cannot be replayed. */
    reserve(key: CampaignEvidenceKey): void;
    /** A single writer reservation can publish a ready group, but nothing dispatches before this commit. */
    reserveBatch(keys: readonly CampaignEvidenceKey[]): void;
    settle(key: CampaignEvidenceKey, result: EvidenceSettlement): void;
    /** Host-only: partition membership must never be passed to a proposer. */
    read(evaluationId: string): readonly CampaignEvidenceRow[];
    close(): void;
}
