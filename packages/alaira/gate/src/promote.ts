import type { ActiveHarnessPointer, ActivePointerRecord } from '@deepseek-ai/dsh-alaira-userland'
import type { ModelHarnessProfileStore } from '@deepseek-ai/dsh-alaira-userland'
import { identityKey } from '@deepseek-ai/dsh-alaira-userland'
import { canonicalVerificationMarkDigest } from '@deepseek-ai/dsh-alaira-experiment-ledger'
import type {
  ExperimentAuditRecord,
  ExperimentEntry,
  ExperimentRecord,
  ExperimentLedger,
  PartitionMetrics,
} from '@deepseek-ai/dsh-alaira-experiment-ledger'
import {
  issueAcceptedCandidateMark,
  parseExperimentEntry,
  parseVerificationMarkInput,
  type HostMarkCredential,
  type VerificationMark,
  type VerificationMarkInput,
} from '@deepseek-ai/dsh-alaira-experiment-ledger'
import {
  GATE_VERSION,
  canonicalCampaignMetricsDigest,
  metricsFromPartitionSnapshot,
  type GateEvaluationResult,
  type GateHeldMetrics,
} from './gate.ts'

export const SEALED_PARTITION_CONSUMED = 'sealed-partition-consumed' as const
export const DSL_CHECKPOINT_REGRESSION = 'dsl-checkpoint-regression' as const

export interface GatePromotionContext {
  readonly roundId: string
  readonly candidateId: string
  readonly diffDigest: string
  readonly auditRecord: ExperimentAuditRecord
  readonly partitionMetrics: PartitionMetrics
  readonly driverVersion: string
  readonly driverFingerprint: string
  readonly seeds: ExperimentEntry['seeds']
  readonly profileDigest: string
  readonly suiteDigest: string
  readonly gateResult: GateEvaluationResult
}

export interface GatePromotionOutcome {
  readonly mark: VerificationMark
  readonly pointer: ActivePointerRecord
  readonly candidateRecord: ExperimentEntry
}

export interface PreparedPromotion {
  readonly expectedTip: string
  readonly entry: ExperimentEntry
  readonly verification: VerificationMarkInput
}

function assertPreparedPromotion(prepared: PreparedPromotion): void {
  if (prepared.entry.decision !== 'accept' || prepared.entry.gateVersion !== GATE_VERSION
    || prepared.verification.gateVersion !== GATE_VERSION
    || prepared.verification.metricsDigest !== canonicalCampaignMetricsDigest(
      metricsFromPartitionSnapshot(prepared.entry.partitionMetrics),
    )) {
    throw new Error('gate-promote: prepared acceptance and verification do not match')
  }
}

/** Decode a prepared promotion from a verified owner journal; it contains no credentials or task bodies. */
export function parsePreparedPromotion(value: unknown): PreparedPromotion {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('promotion-intent-untrusted')
  const row = value as Record<string, unknown>
  if (typeof row.expectedTip !== 'string' || !/^[a-f0-9]{64}$/.test(row.expectedTip)) throw new Error('promotion-intent-untrusted')
  const prepared = {
    expectedTip: row.expectedTip, entry: parseExperimentEntry(row.entry),
    verification: parseVerificationMarkInput(row.verification),
  }
  assertPreparedPromotion(prepared)
  return prepared
}

function toLedgerPartitionMetrics(metrics: GateHeldMetrics): PartitionMetrics {
  return {
    heldIn: { meanP: metrics.heldIn.passMean, cost: metrics.heldIn.costMean, violations: metrics.heldIn.violations },
    heldOut: { meanP: metrics.heldOut.passMean, cost: metrics.heldOut.costMean, violations: metrics.heldOut.violations },
  }
}

function buildVerificationInput(
  context: GatePromotionContext,
  metrics: GateHeldMetrics,
): VerificationMarkInput {
  return {
    artifactDigest: context.profileDigest,
    gateVersion: GATE_VERSION,
    suiteDigest: context.suiteDigest,
    metricsDigest: canonicalCampaignMetricsDigest(metrics),
  }
}

export interface PromotionReconcileHint {
  readonly profileDigest: string
}

export interface VerifiedPromotion {
  readonly profileDigest: string
  readonly markDigest: string
  readonly suiteDigest: string
  readonly entry: ExperimentEntry
}

/**
 * Read the latest committed promotion, validating its accepted entry and rejecting revoked or legacy marks.
 * @param ledger Verified host ledger; rollback is a barrier to older promotion recovery.
 * @returns Latest bound promotion, or null when no mark exists.
 */
export function latestVerifiedPromotion(ledger: ExperimentLedger): VerifiedPromotion | null {
  const records = ledger.read()
  for (const record of [...records].reverse()) {
    if (record.payload.kind === 'candidate' && record.payload.entry.decision === 'rollback') {
      throw new Error('gate-reconcile: latest promotion was rolled back')
    }
    if (record.payload.kind !== 'verification-mark') continue
    const mark = record.payload.mark
    if (mark.gateVersion !== GATE_VERSION) throw new Error('gate-reconcile: legacy mark does not bind a profile')
    const accepted = records[mark.ledgerSequence - 1]
    if (mark.ledgerSequence !== record.sequence - 1 || accepted?.payload.kind !== 'candidate' || accepted.payload.entry.decision !== 'accept'
      || accepted.payload.entry.gateVersion !== mark.gateVersion
      || canonicalCampaignMetricsDigest(metricsFromPartitionSnapshot(accepted.payload.entry.partitionMetrics)) !== mark.metricsDigest) {
      throw new Error('gate-reconcile: verification mark has no matching accepted evaluation')
    }
    return {
      profileDigest: mark.artifactDigest, markDigest: canonicalVerificationMarkDigest(mark),
      suiteDigest: mark.suiteDigest, entry: accepted.payload.entry,
    }
  }
  return null
}

/** Converge pointer to the latest ledger verification mark when promotion activation did not finish. */
export async function reconcilePointerWithLedger(
  ledger: ExperimentLedger,
  pointer: ActiveHarnessPointer,
  store: ModelHarnessProfileStore,
  hint: PromotionReconcileHint,
): Promise<ActivePointerRecord> {
  const promotion = latestVerifiedPromotion(ledger)
  if (!promotion) throw new Error('gate-reconcile: ledger has no verification mark')
  if (hint.profileDigest !== promotion.profileDigest) throw new Error('gate-reconcile: requested profile differs from marked profile')
  const { markDigest, profileDigest } = promotion
  await store.resolveByDigest(profileDigest)
  const active = pointer.active
  if (active?.markDigest === markDigest && active.profileDigest === hint.profileDigest) {
    return active
  }
  return pointer.activate(profileDigest, markDigest)
}

/**
 * Prepare an approved summary and expected ledger tip without writing either record.
 * @param ledger Trusted ledger whose current tip becomes the commit precondition.
 * @param context Host-approved gate result and the evaluated profile identity.
 * @returns Serializable preparation without a host credential.
 */
export function prepareAcceptedCandidate(ledger: ExperimentLedger, context: GatePromotionContext): PreparedPromotion {
  if (context.gateResult.decision !== 'accept') throw new Error('gate-promote: candidate not accepted')
  const metrics = metricsFromPartitionSnapshot(context.partitionMetrics)
  const entry: ExperimentEntry = {
    roundId: context.roundId,
    candidateId: context.candidateId,
    diffDigest: context.diffDigest,
    auditRecord: context.auditRecord,
    partitionMetrics: toLedgerPartitionMetrics(metrics),
    gateVersion: GATE_VERSION,
    driverVersion: context.driverVersion,
    driverFingerprint: context.driverFingerprint,
    seeds: context.seeds,
    decision: 'accept',
    reasonCodes: [...context.gateResult.reasonCodes],
  }
  return {
    expectedTip: ledger.read().at(-1)?.digest ?? '0'.repeat(64), entry,
    verification: buildVerificationInput(context, metrics),
  }
}

/** Commit the prepared acceptance/mark atomically, then activate its verified archived profile. */
export async function commitPreparedPromotion(
  credential: HostMarkCredential, ledger: ExperimentLedger, pointer: ActiveHarnessPointer,
  prepared: PreparedPromotion, store: ModelHarnessProfileStore,
): Promise<GatePromotionOutcome> {
  assertPreparedPromotion(prepared)
  const profileDigest = prepared.verification.artifactDigest
  await store.resolveByDigest(profileDigest)
  const mark = issueAcceptedCandidateMark(credential, ledger, prepared.entry, prepared.verification, prepared.expectedTip)
  let pointerRecord: ActivePointerRecord
  try {
    pointerRecord = await pointer.activate(profileDigest, mark.digest)
  } catch (error) {
    pointerRecord = await reconcilePointerWithLedger(ledger, pointer, store, { profileDigest })
    if (pointerRecord.markDigest !== mark.digest || pointerRecord.profileDigest !== profileDigest) throw error
  }
  return { mark, pointer: pointerRecord, candidateRecord: prepared.entry }
}

/** Prepare and atomically commit a host-approved promotion; pointer recovery is idempotent. */
export async function promoteAcceptedCandidate(
  credential: HostMarkCredential, ledger: ExperimentLedger, pointer: ActiveHarnessPointer,
  context: GatePromotionContext, store: ModelHarnessProfileStore,
): Promise<GatePromotionOutcome> {
  return commitPreparedPromotion(credential, ledger, pointer, prepareAcceptedCandidate(ledger, context), store)
}

export interface GateRollbackContext {
  readonly roundId: string
  readonly candidateId: string
  readonly diffDigest: string
  readonly auditRecord: ExperimentAuditRecord
  readonly partitionMetrics: PartitionMetrics
  readonly driverVersion: string
  readonly driverFingerprint: string
  readonly seeds: ExperimentEntry['seeds']
  readonly reasonCodes: readonly string[]
  readonly sealedPartitionConsumed: boolean
  readonly sealedDecision?: ExperimentEntry['sealedDecision']
  /** Optional observed source/target pair; refusal prevents rebasing an independent decision onto another activation. */
  readonly expectedTransition?: NonNullable<ExperimentEntry['transition']>
}

export interface GateRollbackOutcome {
  readonly pointer: ActivePointerRecord
  readonly rollbackRecord: ExperimentEntry
}

/**
 * Verify a saved mark against its profile and immediately preceding accepted evaluation.
 * @param records Verified retained ledger history.
 * @param profileDigest Exact restored archive identity.
 * @param markDigest Existing mark; historical unmarked baselines may omit it for host-requested rollback.
 * @returns Verified prior promotion, or undefined for an omitted historical mark; a present mark must bind the complete profile.
 */
export function assertRollbackTargetMark(
  records: readonly ExperimentRecord[], profileDigest: string, markDigest?: string,
): VerifiedPromotion | undefined {
  if (markDigest === undefined) return
  const record = records.find(row => row.payload.kind === 'verification-mark'
    && row.payload.mark.gateVersion === GATE_VERSION && row.payload.mark.artifactDigest === profileDigest
    && canonicalVerificationMarkDigest(row.payload.mark) === markDigest)
  if (record?.payload.kind !== 'verification-mark') throw new Error('gate-rollback: previous mark does not bind the restored profile')
  const accepted = records[record.payload.mark.ledgerSequence - 1]
  if (record.payload.mark.ledgerSequence !== record.sequence - 1 || accepted?.payload.kind !== 'candidate'
    || accepted.payload.entry.decision !== 'accept'
    || accepted.payload.entry.gateVersion !== GATE_VERSION
    || canonicalCampaignMetricsDigest(metricsFromPartitionSnapshot(accepted.payload.entry.partitionMetrics))
      !== record.payload.mark.metricsDigest) {
    throw new Error('gate-rollback: previous mark has no matching accepted evaluation')
  }
  return { profileDigest, markDigest, suiteDigest: record.payload.mark.suiteDigest, entry: accepted.payload.entry }
}

/**
 * Reconcile the latest rollback for the active model, unless superseded by a later promotion.
 * @param ledger Verified host history; legacy rollback rows without a target cannot be replayed.
 * @param pointer Current model's durable active pointer.
 * @param store Archived profiles, validated before restoring the target and its existing mark.
 * @returns The applicable restored rollback, or null when none applies to this model.
 */
export async function reconcileRollbackWithLedger(
  ledger: ExperimentLedger, pointer: ActiveHarnessPointer, store: ModelHarnessProfileStore,
): Promise<GateRollbackOutcome | null> {
  const records = ledger.read()
  if (!records.some(row => row.payload.kind === 'candidate' && row.payload.entry.decision === 'rollback')) return null
  const active = pointer.active
  if (!active) throw new Error('gate-rollback: no active profile identity')
  const current = await store.get(active.profileDigest)
  for (const record of [...records].reverse()) {
    if (record.payload.kind === 'verification-mark') {
      if (record.payload.mark.gateVersion !== GATE_VERSION) throw new Error('gate-rollback: legacy mark cannot identify the latest profile')
      const marked = await store.get(record.payload.mark.artifactDigest)
      if (identityKey(marked.identity) === identityKey(current.identity)) return null
      continue
    }
    const entry = record.payload.entry
    if (entry.decision !== 'rollback') continue
    const transition = entry.transition
    if (!transition || entry.gateVersion !== GATE_VERSION) throw new Error('gate-rollback: legacy rollback has no durable target')
    const target = await store.get(transition.toProfileDigest)
    if (identityKey(target.identity) !== identityKey(current.identity)) continue
    const source = await store.get(transition.fromProfileDigest)
    if (identityKey(source.identity) !== identityKey(target.identity)) throw new Error('gate-rollback: target belongs to another model')
    if (active.profileDigest !== transition.fromProfileDigest && active.profileDigest !== transition.toProfileDigest) {
      throw new Error('gate-rollback: active profile differs from the recorded transition')
    }
    assertRollbackTargetMark(records, transition.toProfileDigest, transition.toMarkDigest)
    return { pointer: await pointer.restore(transition.toProfileDigest, transition.toMarkDigest), rollbackRecord: entry }
  }
  return null
}

/**
 * Persist the exact rollback target before changing the pointer. A failed pointer write remains recoverable.
 * Sealed-checkpoint labels are added only when the caller reports sealed consumption.
 */
export async function rollbackAfterGateRegression(
  ledger: ExperimentLedger,
  pointer: ActiveHarnessPointer,
  context: GateRollbackContext,
  store: ModelHarnessProfileStore,
): Promise<GateRollbackOutcome> {
  const active = pointer.active
  if (!active?.revertDigest || active.revertDigest === active.profileDigest) throw new Error('gate-rollback: no prior profile to restore')
  const expected = context.expectedTransition
  if (expected && (expected.fromProfileDigest !== active.profileDigest || expected.toProfileDigest !== active.revertDigest
    || expected.toMarkDigest !== active.revertMarkDigest)) {
    throw new Error('gate-rollback: active transition differs from the observed decision')
  }
  const records = ledger.read()
  const expectedTip = records.at(-1)?.digest ?? '0'.repeat(64)
  assertRollbackTargetMark(records, active.revertDigest, active.revertMarkDigest)
  const target = await store.resolveByDigest(active.revertDigest)
  const source = await store.get(active.profileDigest)
  if (identityKey(target.identity) !== identityKey(source.identity)) throw new Error('gate-rollback: target belongs to another model')
  if (JSON.stringify(pointer.active) !== JSON.stringify(active)) throw new Error('gate-rollback: active pointer changed during preparation')
  const reasonCodes = [...context.reasonCodes]
  if (context.sealedPartitionConsumed && !reasonCodes.includes(DSL_CHECKPOINT_REGRESSION)) reasonCodes.push(DSL_CHECKPOINT_REGRESSION)
  if (context.sealedPartitionConsumed && !reasonCodes.includes(SEALED_PARTITION_CONSUMED)) {
    reasonCodes.push(SEALED_PARTITION_CONSUMED)
  }
  const rollbackRecord: ExperimentEntry = {
    roundId: context.roundId,
    candidateId: context.candidateId,
    diffDigest: context.diffDigest,
    auditRecord: context.auditRecord,
    partitionMetrics: context.partitionMetrics,
    gateVersion: GATE_VERSION,
    driverVersion: context.driverVersion,
    driverFingerprint: context.driverFingerprint,
    seeds: context.seeds,
    decision: 'rollback',
    reasonCodes,
    transition: {
      fromProfileDigest: active.profileDigest, toProfileDigest: active.revertDigest,
      ...(active.revertMarkDigest === undefined ? {} : { toMarkDigest: active.revertMarkDigest }),
    },
    ...(context.sealedDecision === undefined ? {} : { sealedDecision: context.sealedDecision }),
  }
  ledger.appendCandidate(rollbackRecord, expectedTip)
  const restored = await reconcileRollbackWithLedger(ledger, pointer, store)
  if (!restored) throw new Error('gate-rollback: durable transition is no longer current')
  return restored
}
