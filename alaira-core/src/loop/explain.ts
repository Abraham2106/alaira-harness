/**
 * `explain(profileDigest)` (ADR-D6, docs/proyecto/04 §7.1): walk back from an active profile to the evidence that
 * produced it — mark, ledger acceptance, gate decision, candidate and baseline evaluations, per-task observations,
 * diff, proposer audit and the failure signature it targeted. Read-only over the stores; never returns task content.
 * Every link that cannot be found is named in `gaps`, so a lineage is either complete or says exactly where it breaks.
 */
import type { ExperimentEntry, ExperimentRecord, VerificationMarkBody } from '../ledger/ledger.ts'
import { evaluationEfficiency } from './campaign-cost.ts'
import type { EvidenceStore } from '../stores/evidence-store.ts'
import type { JournalStepRecord, JournalStore } from '../stores/journal-store.ts'
import type { LedgerStore } from '../stores/ledger-store.ts'

export interface EvaluationLineage {
  readonly evaluationId: string | null
  readonly metrics: unknown
  readonly observations: { readonly total: number, readonly passed: number, readonly failed: number } | null
  /** Report-only: tokens per solved task by partition and pass counts by task family. Null without evidence. */
  readonly efficiency: ReturnType<typeof evaluationEfficiency> | null
}

export interface ProfileLineage {
  readonly profileDigest: string
  readonly complete: boolean
  readonly gaps: readonly string[]
  readonly mark: (VerificationMarkBody & { readonly ledgerRecordSequence: number }) | null
  readonly acceptance: Pick<ExperimentEntry, 'roundId' | 'candidateId' | 'diffDigest' | 'decision' | 'reasonCodes' | 'gateVersion' | 'partitionMetrics'> | null
  readonly campaign: { readonly campaignId: string, readonly roundNumber: number } | null
  readonly gate: { readonly decision: string, readonly reasonCodes: readonly string[], readonly deltas: unknown } | null
  readonly candidateEvaluation: EvaluationLineage | null
  readonly baselineEvaluation: EvaluationLineage | null
  readonly diff: { readonly digest: string, readonly matchesLedger: boolean } | null
  readonly audit: { readonly targetSignature: string, readonly surface: string, readonly expectedEffect: string, readonly regressionRisks: readonly string[] } | null
  readonly targetSignature: { readonly signatureKey: string, readonly taskIds: readonly string[], readonly occurrences: number } | null
  /** Expected effect against what was measured: target-signature tasks that failed in the baseline and passed after. */
  readonly effect: { readonly targetTasks: number, readonly fixed: readonly string[], readonly stillFailing: readonly string[] } | null
}

export interface ExplainSources {
  readonly ledger: LedgerStore
  readonly journal: JournalStore
  readonly evidence?: EvidenceStore
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
const asString = (value: unknown): string | null => typeof value === 'string' ? value : null

function evaluation(step: JournalStepRecord | undefined, evidence: EvidenceStore | undefined, gaps: string[], label: string): EvaluationLineage | null {
  if (step === undefined) { gaps.push(`${label}: evaluation step not journaled`); return null }
  const evaluationId = asString(step.payload.evaluationId)
  let observations: EvaluationLineage['observations'] = null
  let efficiency: EvaluationLineage['efficiency'] = null
  if (evaluationId === null) gaps.push(`${label}: evaluation has no evaluationId`)
  else if (evidence === undefined) gaps.push(`${label}: no evidence store supplied`)
  else {
    const rows = evidence.read(evaluationId)
    if (rows.length === 0) gaps.push(`${label}: no observations for ${evaluationId}`)
    observations = {
      total: rows.length,
      passed: rows.filter(row => row.status === 'pass').length,
      failed: rows.filter(row => row.state === 'failed' || (row.status !== null && row.status !== 'pass')).length,
    }
    const scored = rows.filter(row => row.key.partition !== 'sealed')
    efficiency = scored.length === 0 ? null : evaluationEfficiency(scored.map(row => ({ partition: row.key.partition, taskId: row.key.taskId,
      status: row.status, cost: row.cost })))
  }
  return { evaluationId, metrics: step.payload.metrics ?? null, observations, efficiency }
}

function taskOutcomes(evidence: EvidenceStore | undefined, evaluationId: string | null): Map<string, boolean> {
  const outcomes = new Map<string, boolean>()
  if (evidence === undefined || evaluationId === null) return outcomes
  for (const row of evidence.read(evaluationId)) {
    if (row.key.partition !== 'heldIn') continue
    const passed = row.status === 'pass'
    outcomes.set(row.key.taskId, (outcomes.get(row.key.taskId) ?? true) && passed)
  }
  return outcomes
}

/** Explain how `profileDigest` became active. Uses the most recent verification mark for that digest. */
export function explain(profileDigest: string, sources: ExplainSources): ProfileLineage {
  const gaps: string[] = []
  const records = sources.ledger.read()
  const markRecord = records.filter((row): row is ExperimentRecord & { payload: { kind: 'verification-mark', mark: VerificationMarkBody } } =>
    row.payload.kind === 'verification-mark' && row.payload.mark.artifactDigest === profileDigest).at(-1)
  if (markRecord === undefined) gaps.push('mark: no verification mark for this profile')
  const mark = markRecord === undefined ? null : { ...markRecord.payload.mark, ledgerRecordSequence: markRecord.sequence }
  const acceptedRecord = mark === null ? undefined : records.find(row => row.sequence === mark.ledgerSequence)
  const entry = acceptedRecord?.payload.kind === 'candidate' ? acceptedRecord.payload.entry : undefined
  if (mark !== null && (entry === undefined || entry.decision !== 'accept')) gaps.push('acceptance: mark does not point at an accepted ledger entry')
  const acceptance = entry === undefined ? null : {
    roundId: entry.roundId, candidateId: entry.candidateId, diffDigest: entry.diffDigest, decision: entry.decision,
    reasonCodes: entry.reasonCodes, gateVersion: entry.gateVersion, partitionMetrics: entry.partitionMetrics,
  }

  const steps = sources.journal.readSteps()
  const promote = steps.filter(step => step.step === 'promote' && step.payload.profileDigest === profileDigest && step.payload.skipped !== true).at(-1)
  if (promote === undefined) gaps.push('campaign: no promote step for this profile in the journal')
  const campaign = promote === undefined ? null : { campaignId: promote.campaignId, roundNumber: promote.roundNumber }
  const inRound = (step: JournalStepRecord) => campaign !== null && step.campaignId === campaign.campaignId && step.roundNumber === campaign.roundNumber
  const candidateId = acceptance?.candidateId ?? null
  const forCandidate = (name: JournalStepRecord['step']) =>
    steps.filter(step => inRound(step) && step.step === name && step.payload.candidateId === candidateId).at(-1)

  const gateStep = candidateId === null ? undefined : steps.filter(step => inRound(step) && step.step === 'candidate_gate'
    && step.payload.candidateId === candidateId && step.payload.decision === 'accept').at(-1)
  if (gateStep === undefined) gaps.push('gate: no accepting gate decision journaled for the candidate')
  const gate = gateStep === undefined ? null : {
    decision: String(gateStep.payload.decision),
    reasonCodes: Array.isArray(gateStep.payload.reasonCodes) ? gateStep.payload.reasonCodes.map(String) : [],
    deltas: gateStep.payload.deltas ?? null,
  }
  if (gateStep !== undefined && gateStep.payload.deltas === undefined) gaps.push('gate: deltas not journaled')

  const candidateStep = forCandidate('candidate_evaluate')
  const baselineStep = steps.filter(step => inRound(step) && step.step === 'evaluate').at(-1)
  const candidateEvaluation = evaluation(candidateStep, sources.evidence, gaps, 'candidate')
  const baselineEvaluation = evaluation(baselineStep, sources.evidence, gaps, 'baseline')

  const preflight = forCandidate('candidate_preflight')
  const journaledDiff = asString(preflight?.payload.diffDigest)
  if (journaledDiff === null) gaps.push('diff: candidate diff digest not journaled')
  const diff = journaledDiff === null ? null : { digest: journaledDiff, matchesLedger: journaledDiff === acceptance?.diffDigest }
  if (diff !== null && !diff.matchesLedger) gaps.push('diff: journaled diff differs from the ledger acceptance')

  const rawAudit = asRecord(preflight?.payload.audit)
  const audit = rawAudit === null ? null : {
    targetSignature: String(rawAudit.targetSignature ?? ''), surface: String(rawAudit.surface ?? ''),
    expectedEffect: String(rawAudit.expectedEffect ?? ''),
    regressionRisks: Array.isArray(rawAudit.regressionRisks) ? rawAudit.regressionRisks.map(String) : [],
  }
  if (audit === null) gaps.push('audit: proposer audit record not journaled')

  const evidenceStep = steps.filter(step => inRound(step) && step.step === 'evidence').at(-1)
  const signatures = Array.isArray(evidenceStep?.payload.signatures) ? evidenceStep.payload.signatures.map(asRecord).filter(row => row !== null) : []
  const matched = audit === null ? undefined : signatures.find(row => row.signatureKey === audit.targetSignature)
  const targetSignature = matched === undefined ? null : {
    signatureKey: String(matched.signatureKey),
    taskIds: Array.isArray(matched.taskIds) ? matched.taskIds.map(String) : [],
    occurrences: typeof matched.occurrences === 'number' ? matched.occurrences : 0,
  }
  if (audit !== null && targetSignature === null) gaps.push('signature: audit target does not match a mined failure signature')

  let effect: ProfileLineage['effect'] = null
  if (targetSignature !== null && sources.evidence !== undefined
    && candidateEvaluation?.evaluationId && baselineEvaluation?.evaluationId) {
    const before = taskOutcomes(sources.evidence, baselineEvaluation.evaluationId)
    const after = taskOutcomes(sources.evidence, candidateEvaluation.evaluationId)
    const failingBefore = targetSignature.taskIds.filter(task => before.get(task) === false)
    effect = {
      targetTasks: targetSignature.taskIds.length,
      fixed: failingBefore.filter(task => after.get(task) === true),
      stillFailing: failingBefore.filter(task => after.get(task) !== true),
    }
  } else if (targetSignature !== null) gaps.push('effect: measured effect needs both evaluations and the evidence store')

  return Object.freeze({
    profileDigest, complete: gaps.length === 0, gaps: Object.freeze(gaps), mark, acceptance, campaign, gate,
    candidateEvaluation, baselineEvaluation, diff, audit, targetSignature, effect,
  })
}
