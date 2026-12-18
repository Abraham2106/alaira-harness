/** Replay a verified campaign snapshot without trusting an aggregate or reusing a spent operation. */
import type { JournalStepRecord } from '../stores/journal-store.ts';
import { type ModelTokenCost } from '../tasks/model-token-cost.ts';
export type CampaignCostStage = 'baseline' | 'proposer' | 'candidate' | 'merge';
/**
 * A campaign starts and settles at most one operation at a time; an interruption is terminal.
 *
 * A process killed during an operation leaves its reservation open at the end of the journal: it is returned as `open`
 * (and the cost is not complete) so the resuming process can close it with an abandoned receipt. An abandoned receipt
 * (`abandoned: true`, zero tokens, incomplete) records that the operation's spend is unknown; it does not mark the
 * campaign cost incomplete, it is counted in `abandoned` so a configured budget can refuse to continue on a lower bound.
 */
export declare function replayCampaignCost(steps: readonly JournalStepRecord[]): {
    spentCost: number;
    costComplete: boolean;
    interrupted: boolean;
    open?: JournalStepRecord;
    abandoned: number;
};
/** Preserve known nonnegative components, and retain an individually observed overflow separately. */
export declare function settleCampaignCost(spent: number, raw: ModelTokenCost): {
    cost: ModelTokenCost;
    spentCost: number;
    uncombinedTotal?: number;
};
/** Subtract the previous cumulative reading; a reset makes the delta unknown, not negative. */
export declare function proposerSpendDelta(cumulative: ModelTokenCost, previousTotal: number, previousCalls: number): ModelTokenCost;
