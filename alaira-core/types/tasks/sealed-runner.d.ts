/**
 * Sealed checkpoint runner with the SQLite budget (adapter, ADR-D5). The checkpoint logic lives in
 * `sealed-checkpoint.ts` and depends only on the `SealedBudgetStore` port; this file plugs in the durable store.
 */
import type { AuditReaderPort, EvaluationRequestPort, ModelDriverPort, TaskEvaluatorPort } from './ports.ts';
import type { TaskCatalog } from './catalog.ts';
import { SealedCheckpointService, type SealedCheckpointServiceOptions } from './sealed-checkpoint.ts';
export * from './sealed-checkpoint.ts';
export interface SealedCheckpointRunnerOptions extends SealedCheckpointServiceOptions {
    /** Absolute host-owned durable budget path, reused across process restarts. */
    readonly statePath: string;
}
export declare class SealedCheckpointRunner extends SealedCheckpointService {
    constructor(catalog: TaskCatalog, evaluator: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort>, audit: AuditReaderPort, options: SealedCheckpointRunnerOptions);
}
