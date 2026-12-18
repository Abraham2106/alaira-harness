/** Replay a verified campaign snapshot without trusting an aggregate or reusing a spent operation. */
import type { JournalStepRecord } from '../stores/journal-store.ts';
import { type ModelTokenCost } from '../tasks/model-token-cost.ts';
export type CampaignCostStage = 'baseline' | 'proposer' | 'candidate' | 'merge';
/**
 * A campaign starts and settles at most one operation at a time; an interruption is terminal.
 *
 * A process killed during an operation leaves its reservation open at the end of the journal: it is returned as `open`
 * (and the cost is not settled) so the resuming process can close it with an abandoned receipt. An abandoned receipt
 * (`abandoned: true`, zero tokens, incomplete) records that the operation's spend is unknown and is counted in
 * `abandoned`. It leaves the cost `settled`, so a campaign without a budget may continue, but never `costComplete`:
 * `spentCost` is then a lower bound, and a configured budget refuses to continue on it.
 */
export declare function replayCampaignCost(steps: readonly JournalStepRecord[]): {
    spentCost: number;
    /** Every operation is closed and every receipt carries complete usage, an abandoned receipt aside. */
    settled: boolean;
    /** Settled with no abandoned operation: `spentCost` is the exact spend rather than a lower bound. */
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
/** One settled task observation, as the evidence store keeps it. Structural so callers need no store types. */
export interface EfficiencyRow {
    readonly partition: string;
    readonly taskId: string;
    readonly status: string | null;
    readonly cost: {
        readonly total: number;
        readonly complete: boolean;
    } | null;
}
/** Report-only efficiency of one partition. `tokensPerSolved` is null when `solved` is 0. */
export interface PartitionEfficiency {
    /** Denominators: observations summed (`tokens`), observations with status pass (`solved`), observations (`total`). */
    readonly tokens: number;
    readonly solved: number;
    readonly total: number;
    readonly tokensPerSolved: number | null;
    /** True when any observation lacked complete cost: `tokens` and `tokensPerSolved` are then lower bounds. */
    readonly tokensLowerBound: boolean;
}
/** The family a task id belongs to by naming convention (`am-sum-03-ingest` is `am-sum`), or null when it has no number. */
export declare function taskFamily(taskId: string): string | null;
export declare function partitionEfficiency(rows: readonly EfficiencyRow[]): PartitionEfficiency;
/** Efficiency by partition name, and pass counts by task family within each partition. */
export declare function evaluationEfficiency(rows: readonly EfficiencyRow[]): {
    partitions: Record<string, PartitionEfficiency>;
    families: Record<string, Record<string, {
        passed: number;
        total: number;
    }>>;
};
