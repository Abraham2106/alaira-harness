/** Kernel-owned, content-free write-ahead evidence for observed task evaluations. */
import type { EvidenceStore } from '../stores/evidence-store.ts';
import type { ModelTokenCost } from './ports.ts';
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
}
export declare class CampaignEvidenceStore implements EvidenceStore {
    private readonly db;
    constructor(path: string);
    /** Durable reservation must precede inference. Existing rows, including failures, cannot be replayed. */
    reserve(key: CampaignEvidenceKey): void;
    settle(key: CampaignEvidenceKey, result: {
        status: TaskStatus | null;
        cost: ModelTokenCost;
        usage?: {
            inputTokens: number;
            outputTokens: number;
        };
        failed?: boolean;
    }): void;
    /** Host-only: partition membership must never be passed to a proposer. */
    read(evaluationId: string): readonly CampaignEvidenceRow[];
    close(): void;
}
