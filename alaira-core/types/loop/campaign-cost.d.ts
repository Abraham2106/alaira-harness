/** Replay a verified campaign snapshot without trusting an aggregate or reusing a spent operation. */
import type { JournalStepRecord } from '../stores/journal-store.ts';
import { type ModelTokenCost } from '../tasks/model-token-cost.ts';
export type CampaignCostStage = 'baseline' | 'proposer' | 'candidate' | 'merge';
/** A campaign starts and settles at most one operation at a time; an interruption is terminal. */
export declare function replayCampaignCost(steps: readonly JournalStepRecord[]): {
    spentCost: number;
    costComplete: boolean;
    interrupted: boolean;
};
/** Preserve known nonnegative components, and retain an individually observed overflow separately. */
export declare function settleCampaignCost(spent: number, raw: ModelTokenCost): {
    cost: ModelTokenCost;
    spentCost: number;
    uncombinedTotal?: number;
};
/** Subtract the previous cumulative reading; a reset makes the delta unknown, not negative. */
export declare function proposerSpendDelta(cumulative: ModelTokenCost, previousTotal: number, previousCalls: number): ModelTokenCost;
