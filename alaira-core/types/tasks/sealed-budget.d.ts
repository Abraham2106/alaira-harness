import { SealedBudgetError, type SealedBudgetReceipt, type SealedBudgetStore } from '../stores/sealed-budget-store.ts';
export { SealedBudgetError };
/** Host-private budget database. Neither task bodies nor model requests are retained. */
export declare class SealedCheckpointBudget implements SealedBudgetStore {
    private readonly policyDigest;
    private readonly maximum;
    private readonly db;
    constructor(path: string, policyDigest: string, maximum: number);
    /**
     * Commit consumption before any external work; no automatic release exists.
     * @param checkpointId Preregistered one-use checkpoint selected by the runner.
     * @param executionDigest Hash binding the actual request, model, evaluator and profile context.
     * @returns Nothing; a duplicate or exhausted query fails before dispatch.
     */
    reserve(checkpointId: string, executionDigest: string): void;
    /**
     * Retain the content-free outcome without refunding its reservation.
     * @param checkpointId Already consumed query.
     * @param receipt Serialized numeric/identity outcome constructed by the runner, never model content.
     */
    settle(checkpointId: string, receipt: string): void;
    /**
     * Read a settled reservation without dispatching or refunding a query.
     * @param checkpointId Exact one-use id.
     * @returns Raw owner receipt and its execution/policy digests; the runner validates the JSON before use.
     */
    read(checkpointId: string): SealedBudgetReceipt;
    /** Close only this connection; reservations and outcomes remain durable. */
    close(): void;
}
