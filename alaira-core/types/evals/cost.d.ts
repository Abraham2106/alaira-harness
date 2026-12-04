import type { CostSummary, ExecutionKey, ExecutionRecord, Pricing } from './types.ts';
/** Summarize measured execution cost, retaining a lower bound when evidence is incomplete. */
export declare function summarizeCost(records: readonly ExecutionRecord[], plannedExecutions: readonly ExecutionKey[], pricing: Pricing): CostSummary;
