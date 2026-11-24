import type { ExecutionPlan, ExecutionRun } from './execution-plan.ts';
export interface TaskObservation {
    readonly partition: 'heldIn' | 'heldOut' | 'sealed';
    readonly taskId: string;
    readonly repetition: number;
    readonly evaluationSeed: string;
    readonly passed: boolean;
}
export interface StudyReceipt {
    readonly kind: 'unverified-observations';
    readonly planAmendmentSha256: string;
    readonly runId: string;
    readonly profileNamespace: string;
    readonly modelFingerprint: string;
    readonly proposerSeed?: string;
    readonly journalSha256: string;
    readonly observations: readonly TaskObservation[];
    readonly totalTokens: number | null;
}
/** Structural admission only: the caller must authenticate the journal and task evidence independently. */
export declare function validateStudyReceipt(plan: ExecutionPlan, receipt: StudyReceipt): ExecutionRun;
/** Pairs only exactly matching task, partition, repetition and evaluation-seed keys. */
export declare function pairStudyReceipts(plan: ExecutionPlan, baseline: StudyReceipt, treatment: StudyReceipt): readonly {
    key: string;
    baseline: boolean;
    treatment: boolean;
}[];
