/** Pure token quantity and completeness rules; no host adapters. */
/** Token cost of one evaluation or proposal; a lower bound when `complete` is false. */
export interface ModelTokenCost {
    readonly unit: 'tokens';
    /** Sum of observed input and output tokens. */
    readonly total: number;
    readonly modelCalls: number;
    /** Every consumed call ended successfully and supplied valid usage. Zero calls is complete. */
    readonly complete: boolean;
}
/** A complete token witness must have consistent observed counters in the declared unit. */
export declare function isCompleteModelTokenCost(cost: ModelTokenCost): boolean;
