import { type ActiveProfilePointer, type ProfileStore } from '../stores/profile-store.ts';
import { type LedgerStore } from '../stores/ledger-store.ts';
import type { ActivePointerRecord } from '../userland/index.ts';
import type { ExperimentAuditRecord, ExperimentEntry, ExperimentRecord, PartitionMetrics } from '../ledger/index.ts';
import { type HostMarkCredential, type VerificationMark, type VerificationMarkInput } from '../ledger/index.ts';
import { type GateEvaluationResult } from './gate.ts';
import { type GateVersion } from './version.ts';
export declare const SEALED_PARTITION_CONSUMED: 'sealed-partition-consumed';
export declare const DSL_CHECKPOINT_REGRESSION: 'dsl-checkpoint-regression';
export interface GatePromotionContext {
    readonly roundId: string;
    readonly candidateId: string;
    readonly diffDigest: string;
    readonly auditRecord: ExperimentAuditRecord;
    readonly partitionMetrics: PartitionMetrics;
    readonly driverVersion: string;
    readonly driverFingerprint: string;
    readonly seeds: ExperimentEntry['seeds'];
    readonly profileDigest: string;
    readonly suiteDigest: string;
    readonly gateResult: GateEvaluationResult;
    /** Version the campaign's configuration writes; omitted means gamma-3. */
    readonly gateVersion?: GateVersion;
}
export interface GatePromotionOutcome {
    readonly mark: VerificationMark;
    readonly pointer: ActivePointerRecord;
    readonly candidateRecord: ExperimentEntry;
}
export interface PreparedPromotion {
    readonly expectedTip: string;
    readonly entry: ExperimentEntry;
    readonly verification: VerificationMarkInput;
}
/** Decode a prepared promotion from a verified owner journal; it contains no credentials or task bodies. */
export declare function parsePreparedPromotion(value: unknown): PreparedPromotion;
export interface PromotionReconcileHint {
    readonly profileDigest: string;
    readonly markDigest?: string;
}
export interface VerifiedPromotion {
    readonly profileDigest: string;
    readonly markDigest: string;
    readonly suiteDigest: string;
    readonly entry: ExperimentEntry;
}
/**
 * Read the latest committed promotion, validating its accepted entry and rejecting revoked or legacy marks.
 * @param ledger Verified host ledger; rollback is a barrier to older promotion recovery.
 * @returns Latest bound promotion, or null when no mark exists.
 */
export declare function latestVerifiedPromotion(ledger: LedgerStore): VerifiedPromotion | null;
/** Converge pointer to the latest ledger verification mark when promotion activation did not finish. */
export declare function reconcilePointerWithLedger(ledger: LedgerStore, pointer: ActiveProfilePointer, store: ProfileStore, hint: PromotionReconcileHint): Promise<ActivePointerRecord>;
/**
 * Prepare an approved summary and expected ledger tip without writing either record.
 * @param ledger Trusted ledger whose current tip becomes the commit precondition.
 * @param context Host-approved gate result and the evaluated profile identity.
 * @returns Serializable preparation without a host credential.
 */
export declare function prepareAcceptedCandidate(ledger: LedgerStore, context: GatePromotionContext): PreparedPromotion;
/**
 * Prepare a campaign promotion only for the active revision that supplied its baseline.
 * @param ledger Host ledger used to validate the current authority and set the append precondition.
 * @param pointer Current model's canonical active pointer.
 * @param baseline Pointer observed before evaluating the original profile, including its verification mark.
 * @param context Candidate decision and evaluated archive.
 * @param store Immutable archives used to distinguish profiles belonging to other model identities.
 * @returns An intent bound to the ledger snapshot in which the baseline was still current.
 */
export declare function prepareCampaignPromotion(ledger: LedgerStore, pointer: ActiveProfilePointer, baseline: ActivePointerRecord, context: GatePromotionContext, store: ProfileStore): Promise<PreparedPromotion>;
/** Commit the prepared acceptance/mark atomically, then activate its verified archived profile. */
export declare function commitPreparedPromotion(credential: HostMarkCredential, ledger: LedgerStore, pointer: ActiveProfilePointer, prepared: PreparedPromotion, store: ProfileStore): Promise<GatePromotionOutcome>;
/** Prepare and atomically commit a host-approved promotion; pointer recovery is idempotent. */
export declare function promoteAcceptedCandidate(credential: HostMarkCredential, ledger: LedgerStore, pointer: ActiveProfilePointer, context: GatePromotionContext, store: ProfileStore): Promise<GatePromotionOutcome>;
export interface GateRollbackContext {
    readonly roundId: string;
    readonly candidateId: string;
    readonly diffDigest: string;
    readonly auditRecord: ExperimentAuditRecord;
    readonly partitionMetrics: PartitionMetrics;
    readonly driverVersion: string;
    readonly driverFingerprint: string;
    readonly seeds: ExperimentEntry['seeds'];
    readonly reasonCodes: readonly string[];
    readonly sealedPartitionConsumed: boolean;
    readonly sealedDecision?: ExperimentEntry['sealedDecision'];
    /** Optional observed source/target pair; independent evidence can pin the exact source mark. */
    readonly expectedTransition?: NonNullable<ExperimentEntry['transition']> & {
        readonly fromMarkDigest?: string;
    };
}
export interface GateRollbackOutcome {
    readonly pointer: ActivePointerRecord;
    readonly rollbackRecord: ExperimentEntry;
}
/**
 * Verify a saved mark against its profile and immediately preceding accepted evaluation.
 * @param records Verified retained ledger history.
 * @param profileDigest Exact restored archive identity.
 * @param markDigest Existing mark; historical unmarked baselines may omit it for host-requested rollback.
 * @returns Verified prior promotion, or undefined for an omitted historical mark; a present mark must bind the complete profile.
 */
export declare function assertRollbackTargetMark(records: readonly ExperimentRecord[], profileDigest: string, markDigest?: string): VerifiedPromotion | undefined;
/**
 * Reconcile the latest rollback for the active model, unless superseded by a later promotion.
 * @param ledger Verified host history; legacy rollback rows without a target cannot be replayed.
 * @param pointer Current model's durable active pointer.
 * @param store Archived profiles, validated before restoring the target and its existing mark.
 * @returns The applicable restored rollback, or null when none applies to this model.
 */
export declare function reconcileRollbackWithLedger(ledger: LedgerStore, pointer: ActiveProfilePointer, store: ProfileStore): Promise<GateRollbackOutcome | null>;
/**
 * Persist the exact rollback target before changing the pointer. A failed pointer write remains recoverable.
 * Sealed-checkpoint labels are added only when the caller reports sealed consumption.
 */
export declare function rollbackAfterGateRegression(ledger: LedgerStore, pointer: ActiveProfilePointer, context: GateRollbackContext, store: ProfileStore): Promise<GateRollbackOutcome>;
