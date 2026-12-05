/** Independent host decisions over stored sealed observations; ordinary gates never receive these scores. */
import { hashValue } from '../tasks/canonical.ts'
import type { LedgerStore } from '../stores/ledger-store.ts'
import { areRequiredExecutionsComplete, assertRollbackTargetMark, latestVerifiedPromotion, reconcileRollbackWithLedger,
  rollbackAfterGateRegression } from '../gate/index.ts'
import { SealedSuiteError, type SealedCheckpointService } from '../tasks/sealed-checkpoint.ts'
import type { ActiveHarnessPointer, ModelHarnessProfileStore } from '../userland/index.ts'

/** Fixed paired comparison of the same sealed task under the prior and current archived revisions. */
export interface SealedRegressionCheck {
  readonly id: string
  readonly baselineCheckpointId: string
  readonly candidateCheckpointId: string
}

/** Digest to register on the checkpoint runner before consuming either query. The pair is ordered. */
export function sealedRegressionPolicyDigest(check: SealedRegressionCheck, suiteDigest: string): string {
  if (![check.id, check.baselineCheckpointId, check.candidateCheckpointId].every(value =>
    typeof value === 'string' && /^[A-Za-z0-9_.-]{1,200}$/.test(value))
    || check.baselineCheckpointId === check.candidateCheckpointId
    || typeof suiteDigest !== 'string' || !/^[a-f0-9]{64}$/.test(suiteDigest)) {
    throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-regression: invalid registered pair or suite digest')
  }
  return hashValue({ protocol: 'sealed-regression-mean-v1', checkId: check.id, suiteDigest,
    baselineCheckpointId: check.baselineCheckpointId, candidateCheckpointId: check.candidateCheckpointId })
}

/** Independent operational outcome; no sealed score vector is returned to the ordinary optimizer. */
export interface SealedRegressionDecision {
  readonly checkId: string
  readonly decision: 'kept' | 'rolled_back'
  readonly lateRegressions: number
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
export async function applySealedRegression(
  unpinnedCheck: SealedRegressionCheck, runner: SealedCheckpointService, ledger: LedgerStore,
  pointer: ActiveHarnessPointer, store: ModelHarnessProfileStore, suiteDigest: string,
): Promise<SealedRegressionDecision> {
  const { id, baselineCheckpointId, candidateCheckpointId } = unpinnedCheck
  const check = Object.freeze({ id, baselineCheckpointId, candidateCheckpointId })
  runner.assertDecisionPolicy(sealedRegressionPolicyDigest(check, suiteDigest))
  const baseline = runner.readCheckpoint(check.baselineCheckpointId)
  const candidate = runner.readCheckpoint(check.candidateCheckpointId)
  const a = baseline.result, b = candidate.result
  if (baseline.policyDigest !== candidate.policyDigest || a.taskRefDigest !== b.taskRefDigest
    || a.comparison.planDigest !== b.comparison.planDigest || a.comparison.modelDigest !== b.comparison.modelDigest
    || a.comparison.evaluatorDigest !== b.comparison.evaluatorDigest || a.driverVersion !== b.driverVersion
    || a.driverFingerprint !== b.driverFingerprint || !a.cost.complete || !b.cost.complete
    || !areRequiredExecutionsComplete(a.executions) || !areRequiredExecutionsComplete(b.executions)
    || a.metrics.violations !== 0 || b.metrics.violations !== 0) {
    throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-regression: incomplete or incomparable observations')
  }
  const lateRegressions = a.outcomes.filter((outcome, index) => outcome.score === 1 && b.outcomes[index]?.score === 0).length
  const evidence = {
    checkId: check.id, policyDigest: baseline.policyDigest,
    baselineCheckpointId: check.baselineCheckpointId, candidateCheckpointId: check.candidateCheckpointId,
    baselineReceiptDigest: baseline.receiptDigest, candidateReceiptDigest: candidate.receiptDigest, lateRegressions,
  }
  const existing = ledger.read().find(row => row.payload.kind === 'candidate'
    && row.payload.entry.sealedDecision?.checkId === check.id
    && row.payload.entry.sealedDecision.policyDigest === baseline.policyDigest)
  if (existing?.payload.kind === 'candidate') {
    const previous = existing.payload.entry
    if (JSON.stringify(previous.sealedDecision) !== JSON.stringify(evidence)
      || !previous.transition || previous.transition.fromProfileDigest !== b.profileDigest
      || previous.transition.toProfileDigest !== a.profileDigest) {
      throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-regression: stored decision differs from checkpoint receipts')
    }
    const restored = await reconcileRollbackWithLedger(ledger, pointer, store)
    if (!restored || restored.rollbackRecord.sealedDecision?.checkId !== check.id) {
      throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-regression: decision was superseded')
    }
    return { checkId: check.id, decision: 'rolled_back', lateRegressions }
  }
  const active = pointer.readCurrent()
  if (!a.profileDigest || !b.profileDigest || a.profileDigest === b.profileDigest
    || active?.profileDigest !== b.profileDigest || active.revertDigest !== a.profileDigest || !active.revertMarkDigest) {
    throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-regression: observations do not match a marked rollback target')
  }
  const promoted = latestVerifiedPromotion(ledger)
  const prior = assertRollbackTargetMark(ledger.read(), a.profileDigest, active.revertMarkDigest)
  if (!promoted || promoted.profileDigest !== b.profileDigest || promoted.markDigest !== active.markDigest
    || promoted.suiteDigest !== suiteDigest || promoted.entry.driverFingerprint !== b.driverFingerprint
    || promoted.entry.driverVersion !== b.driverVersion || !prior || prior.suiteDigest !== suiteDigest
    || prior.entry.driverFingerprint !== a.driverFingerprint || prior.entry.driverVersion !== a.driverVersion) {
    throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-regression: profiles differ from their verified evaluations')
  }
  if (b.metrics.meanP >= a.metrics.meanP) return { checkId: check.id, decision: 'kept', lateRegressions }
  await rollbackAfterGateRegression(ledger, pointer, {
    ...promoted.entry, reasonCodes: [], sealedPartitionConsumed: true, sealedDecision: evidence,
    expectedTransition: { fromProfileDigest: b.profileDigest, fromMarkDigest: promoted.markDigest,
      toProfileDigest: a.profileDigest, toMarkDigest: active.revertMarkDigest },
  }, store)
  return { checkId: check.id, decision: 'rolled_back', lateRegressions }
}
