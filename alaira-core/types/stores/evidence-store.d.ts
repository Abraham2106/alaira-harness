/**
 * Host-only campaign observations: one reservation per (evaluation, task, repetition) before model work, settled
 * once with content-free numbers (ADR-D5). SQLite implementation: `CampaignEvidenceStore` in `tasks/campaign-evidence.ts`.
 */
import type { CampaignEvidenceKey, CampaignEvidenceRow } from '../tasks/campaign-evidence.ts';
import type { ModelTokenCost, TaskPolicyAudit } from '../tasks/ports.ts';
import type { TaskResult, TaskStatus } from '../tasks/types.ts';
export interface InvalidAnswerEvidence {
    readonly reason: 'invalid-answer';
    /** Content-free closure mode; absent in rows written before it was recorded. */
    readonly closureFailure?: 'closed-with-progress-text';
    readonly rawVerification: TaskResult;
}
export interface EvidenceSettlement {
    readonly status: TaskStatus | null;
    readonly cost: ModelTokenCost;
    readonly usage?: {
        readonly inputTokens: number;
        readonly outputTokens: number;
    };
    readonly policyAudit?: TaskPolicyAudit;
    readonly invalidAnswer?: InvalidAnswerEvidence;
    readonly failed?: boolean;
}
export interface EvidenceStore {
    /** Reserve before dispatch; throws when the key was already reserved. */
    reserve(key: CampaignEvidenceKey): void;
    /** Optional durable, all-or-none reservation for up to one ready group. Return only after commit. */
    reserveBatch?(keys: readonly CampaignEvidenceKey[]): void;
    /** Settle a reservation exactly once. */
    settle(key: CampaignEvidenceKey, result: EvidenceSettlement): void;
    /** Host-only read; partition membership must never reach a proposer. */
    read(evaluationId: string): readonly CampaignEvidenceRow[];
}
