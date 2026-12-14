import type { JournalStepRecord } from '../stores/journal-store.ts';
interface Attempt {
    round: number;
    candidate: number;
    relativePath: string;
    content: string;
    score: number;
}
/** Project only prior held-in results. Never serialize the journal, gate decision or raw draft. */
export declare function proposalHistory(steps: readonly JournalStepRecord[], campaignId: string, round: number, readPatch: (id: string) => {
    relativePath: string;
    content: string;
}): readonly Attempt[];
export {};
