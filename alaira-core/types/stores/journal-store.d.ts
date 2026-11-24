/**
 * Durable campaign progress, as the campaign loop needs it (ADR-D5). The SQLite implementation is
 * `SelfImprovingJournal` in `loop/journal.ts`; tests and observers may wrap or replace it.
 */
/** Steps a campaign can record, in no particular order. Unknown names are rejected by implementations. */
export declare const JOURNAL_STEP_NAMES: readonly ["cost_observation", "cost_start", "evaluation_interrupted", "round_start", "evaluate", "evidence", "propose", "candidate_preflight", "candidate_evaluate", "candidate_gate", "merge_build", "merge_evaluate", "merge_revalidate", "promotion_intent", "promote", "keep_profile", "round_complete", "campaign_stop", "baseline_start", "baseline_complete", "baseline_interrupted"];
export type JournalStepName = typeof JOURNAL_STEP_NAMES[number];
export interface JournalStepRecord {
    readonly sequence: number;
    readonly campaignId: string;
    readonly roundNumber: number;
    readonly step: JournalStepName;
    readonly payload: Record<string, unknown>;
    readonly at: string;
}
export interface JournalResumeState {
    readonly campaignId: string;
    readonly roundNumber: number;
    readonly lastStep: JournalStepName;
    readonly lastPayload: Record<string, unknown>;
    readonly promotionKeys: readonly string[];
}
/** Append-only step log with idempotent promotion keys. */
export interface JournalStore {
    /** Append one step; the returned record carries its assigned sequence and time. */
    appendStep(campaignId: string, roundNumber: number, step: JournalStepName, payload?: Record<string, unknown>): JournalStepRecord;
    readSteps(): JournalStepRecord[];
    resumeState(campaignId: string): JournalResumeState | null;
    promotionKey(campaignId: string, roundNumber: number, kind: string, artifactDigest: string): string;
    hasPromotion(key: string): boolean;
    commitPromotion(key: string, roundNumber: number): void;
    listPromotionKeys(): string[];
    lastRoundNumber(campaignId: string): number;
}
