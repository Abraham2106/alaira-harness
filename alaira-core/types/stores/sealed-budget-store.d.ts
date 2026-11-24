/** One-use sealed checkpoint budget, as the sealed checkpoint service needs it (ADR-D5). SQLite: `tasks/sealed-budget.ts`. */
/** A committed policy or reservation refuses another query before model dispatch. */
export declare class SealedBudgetError extends Error {
    readonly code: 'POLICY_CHANGED' | 'CONSUMED' | 'EXHAUSTED';
    constructor(code: 'POLICY_CHANGED' | 'CONSUMED' | 'EXHAUSTED', message: string);
}
export interface SealedBudgetReceipt {
    readonly receipt: string;
    readonly executionDigest: string;
    readonly policyDigest: string;
}
export interface SealedBudgetStore {
    /** Commit consumption before any external work; throws `SealedBudgetError` when consumed or exhausted. */
    reserve(checkpointId: string, executionDigest: string): void;
    /** Retain the content-free outcome without refunding the reservation. */
    settle(checkpointId: string, receipt: string): void;
    /** Read a settled reservation; throws when there is none. */
    read(checkpointId: string): SealedBudgetReceipt;
    close(): void;
}
/** Open the durable budget bound to one preregistered policy digest and query maximum. */
export type OpenSealedBudget = (policyDigest: string, maximum: number) => SealedBudgetStore;
