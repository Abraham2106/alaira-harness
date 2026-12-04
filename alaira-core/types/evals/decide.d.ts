import type { EvalSplit, ExecutionRecord, ProductSuite, RunContext, Selection, Variant, VariantReport } from './types.ts';
export interface ComparableReport extends VariantReport {
    readonly comparisonDigest: string;
    readonly uncalibratedJudgements: number;
}
/** One variant, with every planned execution in the denominator. */
export declare function decideVariant(suite: ProductSuite, split: EvalSplit, variant: Variant, records: readonly ExecutionRecord[], context: RunContext): ComparableReport;
export declare function selectVariant(reports: readonly ComparableReport[]): Selection;
