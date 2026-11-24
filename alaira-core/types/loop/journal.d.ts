import { type JournalResumeState, type JournalStepName, type JournalStepRecord, type JournalStore } from '../stores/journal-store.ts';
export type { JournalResumeState, JournalStepName, JournalStepRecord } from '../stores/journal-store.ts';
declare const genesis: string;
/** Append-only loop journal; promotions are keyed to avoid duplicates after crash. */
export declare class SelfImprovingJournal implements JournalStore {
    private readonly db;
    private closed;
    private constructor();
    static open(path: string): Promise<SelfImprovingJournal>;
    appendStep(campaignId: string, roundNumber: number, step: JournalStepName, payload?: Record<string, unknown>): JournalStepRecord;
    readSteps(): JournalStepRecord[];
    resumeState(campaignId: string): JournalResumeState | null;
    promotionKey(campaignId: string, roundNumber: number, kind: string, artifactDigest: string): string;
    hasPromotion(key: string): boolean;
    commitPromotion(key: string, roundNumber: number): void;
    listPromotionKeys(): string[];
    lastRoundNumber(campaignId: string): number;
    close(): void;
    private assertOpen;
}
export { genesis as journalGenesisDigest };
