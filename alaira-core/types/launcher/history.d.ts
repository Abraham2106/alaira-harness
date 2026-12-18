import type { ProfilePatch } from '../proposer/contracts.ts';
import type { JournalStepRecord } from '../stores/journal-store.ts';
interface Observation {
    round: number;
    candidate: number;
    score: number;
    baseline?: number;
    /** Held-in cost of the candidate's evaluation, next to its score. */
    cost?: number;
    baselineCost?: number;
}
interface Attempt extends Observation {
    relativePath: string;
    /** Absent on a deletion. */
    content?: string;
    delete?: true;
    /** UTF-8 bytes of the file the edit left (zero for a deletion). */
    bytes: number;
}
/** Reserve one slot for the largest positive held-in gain. Ties prefer the latest attempt.
 * Selection uses journal metadata so looking back further never increases draft reads. */
export declare function proposalHistory(steps: readonly JournalStepRecord[], campaignId: string, round: number, readPatch: (id: string) => ProfilePatch): readonly Attempt[];
export {};
