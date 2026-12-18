import { resolvePublicationProfile, type ActiveProfilePointer, type ProfileStore } from '../stores/profile-store.ts'
import { observeLedgerTip, type LedgerStore } from '../stores/ledger-store.ts'
import type { ActivePointerRecord } from '../userland/index.ts'
import { identityKey } from '../userland/index.ts'
import { canonicalVerificationMarkDigest } from '../ledger/index.ts'
import type {
  ExperimentAuditRecord,
  ExperimentEntry,
  ExperimentRecord,
  PartitionMetrics,
} from '../ledger/index.ts'
import {
  commitAcceptedCandidateMark,
  parseExperimentEntry,
  parseVerificationMarkInput,
  type HostMarkCredential,
  type VerificationMark,
  type VerificationMarkInput,
} from '../ledger/index.ts'
import {
  canonicalCampaignMetricsDigest,
  metricsFromPartitionSnapshot,
  type GateEvaluationResult,
  type GateHeldMetrics,
} from './gate.ts'
import { GATE_VERSION, GATE_VERSION_GAMMA_4, isReadableGateVersion, type GateVersion } from './version.ts'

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
  /** Version the campaign's configuration writes; omitted means gamma-3. */
  readonly gateVersion?: GateVersion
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

/** Gamma-4 acceptances carry their basis and replay evidence; gamma-3 ones carry neither, as before. */
function hasVersionFields(entry: ExperimentEntry): boolean {
  return entry.gateVersion === GATE_VERSION_GAMMA_4
    ? entry.acceptBasis !== undefined && entry.gateEvidence !== undefined
    : entry.acceptBasis === undefined && entry.gateEvidence === undefined
}

function assertPreparedPromotion(prepared: PreparedPromotion): void {
  if (prepared.entry.decision !== 'accept' || !isReadableGateVersion(prepared.entry.gateVersion)
    || prepared.verification.gateVersion !== prepared.entry.gateVersion || !hasVersionFields(prepared.entry)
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
  gateVersion: GateVersion,
): VerificationMarkInput {
  return {
    artifactDigest: context.profileDigest,
    gateVersion,
    suiteDigest: context.suiteDigest,
    metricsDigest: canonicalCampaignMetricsDigest(metrics),
  }
}

export interface PromotionReconcileHint {
  readonly profileDigest: string
  readonly markDigest?: string
}

const ledgerTip = (records: readonly ExperimentRecord[]): string =>
  records.at(-1)?.digest ?? '0'.repeat(64)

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
export function latestVerifiedPromotion(ledger: LedgerStore): VerifiedPromotion | null {
  return latestPromotionIn(ledger.read())
}

function latestPromotionIn(records: readonly ExperimentRecord[]): VerifiedPromotion | null {
  for (let index = records.length - 1; index >= 0; index--) {
    const record = records[index]!
    if (record.payload.kind === 'candidate' && record.payload.entry.decision === 'rollback') {
      throw new Error('gate-reconcile: latest promotion was rolled back')
    }
    if (record.payload.kind !== 'verification-mark') continue
    const mark = record.payload.mark
    if (!isReadableGateVersion(mark.gateVersion)) throw new Error('gate-reconcile: legacy mark does not bind a profile')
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
  ledger: LedgerStore,
  pointer: ActiveProfilePointer,
  store: ProfileStore,
  hint: PromotionReconcileHint,
): Promise<ActivePointerRecord> {
  const records = ledger.read()
  const promotion = latestPromotionIn(records)
  if (!promotion) throw new Error('gate-reconcile: ledger has no verification mark')
  if (hint.profileDigest !== promotion.profileDigest) throw new Error('gate-reconcile: requested profile differs from marked profile')
  if (hint.markDigest !== undefined && hint.markDigest !== promotion.markDigest) {
    throw new Error('gate-reconcile: requested verification mark was superseded')
  }
  const { markDigest, profileDigest } = promotion
  await store.resolveByDigest(profileDigest)
  return pointer.activate(profileDigest, markDigest, { ledger, expectedTip: ledgerTip(records) })
}

/**
 * Prepare an approved summary and expected ledger tip without writing either record.
 * @param ledger Trusted ledger whose current tip becomes the commit precondition.
 * @param context Host-approved gate result and the evaluated profile identity.
 * @returns Serializable preparation without a host credential.
 */
export function prepareAcceptedCandidate(ledger: LedgerStore, context: GatePromotionContext): PreparedPromotion {
  return prepareAtTip(observeLedgerTip(ledger).digest, context)
}

function prepareAtTip(expectedTip: string, context: GatePromotionContext): PreparedPromotion {
  if (context.gateResult.decision !== 'accept') throw new Error('gate-promote: candidate not accepted')
  const gateVersion = context.gateVersion ?? GATE_VERSION
  if (!isReadableGateVersion(gateVersion)) throw new Error('gate-promote: unknown gate version')
  const { acceptBasis, evidence } = context.gateResult
  // A gamma-3 context cannot smuggle gamma-4 fields in, and a gamma-4 acceptance cannot omit them.
  if (gateVersion === GATE_VERSION_GAMMA_4 ? acceptBasis === undefined || evidence === undefined
    : acceptBasis !== undefined || evidence !== undefined) {
    throw new Error('gate-promote: gate result does not match its version')
  }
  const metrics = metricsFromPartitionSnapshot(context.partitionMetrics)
  const entry: ExperimentEntry = {
    roundId: context.roundId,
    candidateId: context.candidateId,
    diffDigest: context.diffDigest,
    auditRecord: context.auditRecord,
    partitionMetrics: toLedgerPartitionMetrics(metrics),
    gateVersion,
    driverVersion: context.driverVersion,
    driverFingerprint: context.driverFingerprint,
    seeds: context.seeds,
    decision: 'accept',
    reasonCodes: [...context.gateResult.reasonCodes],
    ...(acceptBasis === undefined ? {} : { acceptBasis }),
    ...(evidence === undefined ? {} : { gateEvidence: evidence }),
  }
  return {
    expectedTip, entry,
    verification: buildVerificationInput(context, metrics, gateVersion),
  }
}

/**
 * Prepare a campaign promotion only for the active revision that supplied its baseline.
 * @param ledger Host ledger used to validate the current authority and set the append precondition.
 * @param pointer Current model's canonical active pointer.
 * @param baseline Pointer observed before evaluating the original profile, including its verification mark.
 * @param context Candidate decision and evaluated archive.
 * @param store Immutable archives used to distinguish profiles belonging to other model identities.
 * @returns An intent bound to the ledger snapshot in which the baseline was still current.
 */
export async function prepareCampaignPromotion(
  ledger: LedgerStore, pointer: ActiveProfilePointer, baseline: ActivePointerRecord, context: GatePromotionContext, store: ProfileStore,
): Promise<PreparedPromotion> {
  const records = ledger.read()
  const base = await store.get(baseline.profileDigest)
  const key = identityKey(base.identity)
  const candidate = context.profileDigest === base.digest ? base : await store.get(context.profileDigest)
  if (identityKey(candidate.identity) !== key) throw new Error('promotion-base-changed: candidate belongs to another model')
  const latest = await latestTransitionForModel(records, key, store, base.digest)
  const matches = latest === null ? baseline.markDigest === undefined : latest.kind === 'mark'
    ? latest.profileDigest === baseline.profileDigest && latest.markDigest === baseline.markDigest
    : latest.transition.toProfileDigest === baseline.profileDigest && latest.transition.toMarkDigest === baseline.markDigest
      && baseline.revertDigest === undefined
  if (!matches || !samePointer(pointer.readCurrent(), baseline)) {
    throw new Error('promotion-base-changed: evaluated base is no longer the active ledger decision')
  }
  return prepareAtTip(ledgerTip(records), context)
}

function samePointer(active: ActivePointerRecord | null, expected: ActivePointerRecord): boolean {
  return active !== null && active.version === expected.version && active.profileDigest === expected.profileDigest
    && active.markDigest === expected.markDigest && active.revertDigest === expected.revertDigest
    && active.revertMarkDigest === expected.revertMarkDigest
}

/** Commit the prepared acceptance/mark atomically, then activate its verified archived profile. */
export async function commitPreparedPromotion(
  credential: HostMarkCredential, ledger: LedgerStore, pointer: ActiveProfilePointer,
  prepared: PreparedPromotion, store: ProfileStore,
): Promise<GatePromotionOutcome> {
  assertPreparedPromotion(prepared)
  const profileDigest = prepared.verification.artifactDigest
  await resolvePublicationProfile(store, profileDigest)
  const { mark, tip } = commitAcceptedCandidateMark(credential, ledger, prepared.entry, prepared.verification, prepared.expectedTip)
  let pointerRecord: ActivePointerRecord
  const hint = { profileDigest, markDigest: mark.digest }
  try {
    pointerRecord = await pointer.activate(profileDigest, mark.digest, { ledger, expectedTip: tip })
  } catch {
    pointerRecord = await reconcilePointerWithLedger(ledger, pointer, store, hint)
  }
  return { mark, pointer: pointerRecord, candidateRecord: prepared.entry }
}

/** Prepare and atomically commit a host-approved promotion; pointer recovery is idempotent. */
export async function promoteAcceptedCandidate(
  credential: HostMarkCredential, ledger: LedgerStore, pointer: ActiveProfilePointer,
  context: GatePromotionContext, store: ProfileStore,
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
  /** Optional observed source/target pair; independent evidence can pin the exact source mark. */
  readonly expectedTransition?: NonNullable<ExperimentEntry['transition']> & { readonly fromMarkDigest?: string }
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
    && isReadableGateVersion(row.payload.mark.gateVersion) && row.payload.mark.artifactDigest === profileDigest
    && canonicalVerificationMarkDigest(row.payload.mark) === markDigest)
  if (record?.payload.kind !== 'verification-mark') throw new Error('gate-rollback: previous mark does not bind the restored profile')
  const accepted = records[record.payload.mark.ledgerSequence - 1]
  if (record.payload.mark.ledgerSequence !== record.sequence - 1 || accepted?.payload.kind !== 'candidate'
    || accepted.payload.entry.decision !== 'accept'
    || accepted.payload.entry.gateVersion !== record.payload.mark.gateVersion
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
  ledger: LedgerStore, pointer: ActiveProfilePointer, store: ProfileStore,
): Promise<GateRollbackOutcome | null> {
  const records = ledger.read()
  if (!records.some(row => row.payload.kind === 'candidate' && row.payload.entry.decision === 'rollback')) return null
  const active = pointer.readCurrent()
  if (!active) throw new Error('gate-rollback: no active profile identity')
  const current = await store.get(active.profileDigest)
  const latest = await latestTransitionForModel(records, identityKey(current.identity), store, current.digest)
  if (latest?.kind !== 'rollback') return null
  const { entry, transition, index } = latest
  const source = await store.get(transition.fromProfileDigest)
  const modelKey = identityKey(current.identity)
  if (identityKey(source.identity) !== modelKey) throw new Error('gate-rollback: target belongs to another model')
  // A rollback is bound to the source decision that preceded its durable record,
  // not to whichever mark for the same bytes happens to be in the pointer now.
  const prior = await latestTransitionForModel(records, modelKey, store, source.digest, index - 1)
  if (prior !== null && (prior.kind !== 'mark' || prior.profileDigest !== source.digest)) {
    throw new Error('gate-rollback: source differs from its preceding ledger decision')
  }
  const sourceMark = prior?.markDigest
  assertRollbackTargetMark(records, source.digest, sourceMark)
  const isSource = active.profileDigest === source.digest && active.markDigest === sourceMark
    && active.revertDigest === transition.toProfileDigest && active.revertMarkDigest === transition.toMarkDigest
  const isTarget = active.profileDigest === transition.toProfileDigest && active.markDigest === transition.toMarkDigest
    && active.revertDigest === undefined
  if (!isSource && !isTarget) throw new Error('gate-rollback: active profile differs from the recorded transition')
  assertRollbackTargetMark(records, transition.toProfileDigest, transition.toMarkDigest)
  const restored = await pointer.restore(transition.toProfileDigest, transition.toMarkDigest, {
    ledger, expectedTip: ledgerTip(records), expectedActive: active,
  })
  return { pointer: restored, rollbackRecord: entry }
}

type ModelTransition =
  | { readonly kind: 'mark'; readonly markDigest: string; readonly profileDigest: string }
  | { readonly kind: 'rollback'; readonly entry: ExperimentEntry; readonly transition: NonNullable<ExperimentEntry['transition']>; readonly index: number }

async function latestTransitionForModel(
  records: readonly ExperimentRecord[], modelKey: string, store: ProfileStore, knownProfileDigest: string,
  startAt: number = records.length - 1,
): Promise<ModelTransition | null> {
  for (let index = startAt; index >= 0; index--) {
    const { payload } = records[index]!
    if (payload.kind === 'verification-mark') {
      const { mark } = payload
      if (!isReadableGateVersion(mark.gateVersion)) throw new Error('gate-rollback: legacy mark cannot identify the latest profile')
      if (mark.artifactDigest === knownProfileDigest || identityKey((await store.get(mark.artifactDigest)).identity) === modelKey) {
        return { kind: 'mark', markDigest: canonicalVerificationMarkDigest(mark), profileDigest: mark.artifactDigest }
      }
    } else if (payload.entry.decision === 'rollback') {
      const { entry } = payload
      const { transition } = entry
      if (!transition || !isReadableGateVersion(entry.gateVersion)) throw new Error('gate-rollback: legacy rollback has no durable target')
      if (transition.toProfileDigest === knownProfileDigest
        || identityKey((await store.get(transition.toProfileDigest)).identity) === modelKey) {
        return { kind: 'rollback', entry, transition, index }
      }
    }
  }
  return null
}

/**
 * Persist the exact rollback target before changing the pointer. A failed pointer write remains recoverable.
 * Sealed-checkpoint labels are added only when the caller reports sealed consumption.
 */
export async function rollbackAfterGateRegression(
  ledger: LedgerStore,
  pointer: ActiveProfilePointer,
  context: GateRollbackContext,
  store: ProfileStore,
): Promise<GateRollbackOutcome> {
  const active = pointer.readCurrent()
  if (!active?.revertDigest || active.revertDigest === active.profileDigest) throw new Error('gate-rollback: no prior profile to restore')
  const expected = context.expectedTransition
  if (expected && (expected.fromProfileDigest !== active.profileDigest || expected.toProfileDigest !== active.revertDigest
    || expected.toMarkDigest !== active.revertMarkDigest
    || expected.fromMarkDigest !== undefined && expected.fromMarkDigest !== active.markDigest)) {
    throw new Error('gate-rollback: active transition differs from the observed decision')
  }
  const records = ledger.read()
  const expectedTip = ledgerTip(records)
  assertRollbackTargetMark(records, active.revertDigest, active.revertMarkDigest)
  const target = await resolvePublicationProfile(store, active.revertDigest)
  const source = await store.get(active.profileDigest)
  const modelKey = identityKey(source.identity)
  if (identityKey(target.identity) !== modelKey) throw new Error('gate-rollback: target belongs to another model')
  const latest = await latestTransitionForModel(records, modelKey, store, source.digest)
  const matchesLatest = active.markDigest === undefined ? latest === null : latest?.kind === 'mark'
    && latest.profileDigest === active.profileDigest && latest.markDigest === active.markDigest
  if (!matchesLatest) {
    throw new Error('gate-rollback: active profile does not match the latest durable decision')
  }
  if (active.markDigest !== undefined) assertRollbackTargetMark(records, active.profileDigest, active.markDigest)
  if (!samePointer(pointer.readCurrent(), active)) throw new Error('gate-rollback: active pointer changed during preparation')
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
  const durable = ledger.appendCandidate(rollbackRecord, expectedTip)
  const restored = await pointer.restore(active.revertDigest, active.revertMarkDigest, {
    ledger, expectedTip: durable.digest, expectedActive: active,
  })
  return { pointer: restored, rollbackRecord }
}
