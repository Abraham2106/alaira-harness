import type { LedgerStore } from '../stores/ledger-store.ts';
import { type SealedCheckpointService } from '../tasks/sealed-checkpoint.ts';
import type { ActiveHarnessPointer, ModelHarnessProfileStore } from '../userland/index.ts';
/** Fixed paired comparison of the same sealed task under the prior and current archived revisions. */
export interface SealedRegressionCheck {
    readonly id: string;
    readonly baselineCheckpointId: string;
    readonly candidateCheckpointId: string;
}
/** Digest to register on the checkpoint runner before consuming either query. The pair is ordered. */
export declare function sealedRegressionPolicyDigest(check: SealedRegressionCheck, suiteDigest: string): string;
/** Independent operational outcome; no sealed score vector is returned to the ordinary optimizer. */
export interface SealedRegressionDecision {
    readonly checkId: string;
    readonly decision: 'kept' | 'rolled_back';
    readonly lateRegressions: number;
}
/**
 * Apply a registered comparison using settled observations, never caller-declared quality or consumption.
 * @param unpinnedCheck Host-fixed pair, bound into the runner's policy before queries.
 * @param runner Independent checkpoint owner; reads do not dispatch model calls.
 * @param ledger Verified promotion/rollback history.
 * @param pointer Current model's durable pointer; both revisions must have existing verification marks.
 * @param store Immutable archives verified before changing the pointer.
 * @param suiteDigest Catalog identity used by this host, required to match the promoted evaluation.
 * @returns A deterministic keep or recoverable rollback; incomplete or mismatched evidence refuses the decision.
 */
export declare function applySealedRegression(unpinnedCheck: SealedRegressionCheck, runner: SealedCheckpointService, ledger: LedgerStore, pointer: ActiveHarnessPointer, store: ModelHarnessProfileStore, suiteDigest: string): Promise<SealedRegressionDecision>;
