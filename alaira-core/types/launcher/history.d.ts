import type { JournalStepRecord } from '../stores/journal-store.ts';
interface Observation {
    round: number;
    candidate: number;
    score: number;
    baseline?: number;
}
interface Attempt extends Observation {
    relativePath: string;
    content: string;
}
/** Reserve one slot for the largest positive held-in gain. Ties prefer the latest attempt.
 * Selection uses journal metadata so looking back further never increases draft reads. */
export declare function proposalHistory(steps: readonly JournalStepRecord[], campaignId: string, round: number, readPatch: (id: string) => {
    relativePath: string;
    content: string;
}): readonly Attempt[];
export {};
