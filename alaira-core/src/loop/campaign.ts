/** Algorithm 1 campaign logic (application, ADR-D5); concrete adapters are bound in `loop.ts`. */
import type { Clock, IdSource } from '../stores/clock.ts'
import type { ActiveProfilePointer, ProfileStore } from '../stores/profile-store.ts'
import type { LedgerStore } from '../stores/ledger-store.ts'
import { createHash } from 'node:crypto'
import type { ExperimentAuditRecord, ExperimentEntry, PartitionMetrics } from '../ledger/index.ts'
import type { HostMarkCredential } from '../ledger/index.ts'
import type { SurfaceManifest } from '../profile/index.ts'
import type { ModelTokenCost } from '../tasks/ports.ts'
import {
  GATE_VERSION,
  areRequiredExecutionsComplete,
  evaluateGate,
  metricsFromPartitionSnapshot,
  latestVerifiedPromotion,
  reconcilePointerWithLedger,
  reconcileRollbackWithLedger,
  prepareAcceptedCandidate,
  parsePreparedPromotion,
  commitPreparedPromotion,
  type GateBaselineInput,
  type GateConfig,
  type GateEvaluationResult,
} from '../gate/index.ts'
import { assertProposerSampling, deriveProposerSeed, ProposerAdapterError, mineFailures } from '../proposer/index.ts'
import type { ProposerCandidate, ProposerSession } from '../proposer/index.ts'
import type { CampaignKernelResult, CampaignRoundMetrics } from '../tasks/index.ts'
import { areCampaignsComparable, CampaignEvaluationError } from '../tasks/index.ts'
import { ToolPreflightRejectedError, isCallableUserlandToolEffect } from '../userland/tool-policy.ts'
import type { mergeAcceptedCandidates } from './merge.ts'
import { selectBestSingleCandidate, type MergeCandidateContribution, type MergePatch } from './merge-plan.ts'
import type { JournalStore } from '../stores/journal-store.ts'
import { campaignEvent, type CampaignEventType } from '../events/catalog.ts'
import { observeJournal } from '../events/journal-bridge.ts'
import { guardedSink, type CampaignEventSink } from '../events/sink.ts'

export const DEFAULT_SELF_IMPROVING_ENABLED = false

export interface SelfImprovingConfig {
  readonly enabled: boolean
  /** Maximum rounds T before stopping. */
  readonly maxRounds: number
  /** Stop after this many consecutive rounds without accepted promotion (τ_par). */
  readonly tauPar: number
  /** Candidates per round K. */
  readonly candidateCount: number
  readonly rho: number
  readonly costBudget?: number
  readonly proposerSeed?: string
  readonly proposerTemperature?: number
}

export class SelfImprovingDisabledError extends Error {
  constructor() {
    super('self-improving-disabled')
    this.name = 'SelfImprovingDisabledError'
  }
}

export type SelfImprovingStopReason =
  | 'max_rounds'
  | 'tau_par'
  | 'cost_budget'
  | 'disabled'
  | 'completed'
  | 'baseline_incomplete'
  | 'cost_unavailable'
  | 'evaluation_interrupted'
  | 'rolled_back'

export interface SelfImprovingRoundSummary {
  readonly roundId: string
  readonly roundNumber: number
  readonly decision: 'promoted' | 'kept' | 'merged'
  readonly acceptedCount: number
  readonly rejectedCount: number
}

export interface SelfImprovingRunResult {
  readonly campaignId: string
  readonly roundsCompleted: number
  readonly stopReason: SelfImprovingStopReason
  readonly summaries: readonly SelfImprovingRoundSummary[]
}

export interface RoundLineageView {
  readonly roundId: string
  readonly roundNumber: number
  readonly decision: ExperimentEntry['decision']
  readonly candidateId: string
  readonly diffDigest: string
  readonly reasonCodes: readonly string[]
}

export interface ActiveProfileLineageView {
  readonly profileDigest: string
  readonly markDigest?: string
}

export interface MarkLineageView {
  readonly digest: string
  readonly gateVersion: string
  readonly ledgerSequence: number
  readonly at: string
}

export interface AcceptedCandidateRecord {
  readonly candidateId: string
  readonly candidateIndex: number
  readonly proposer: ProposerCandidate
  readonly patches: readonly MergePatch[]
  readonly gateResult: GateEvaluationResult
  readonly roundMetrics: CampaignRoundMetrics
}

export interface SelfImprovingCampaignHooks {
  readonly evaluateBaseline: () => Promise<CampaignKernelResult>
  readonly evaluatePatches: (patches: readonly MergePatch[]) => Promise<CampaignKernelResult>
  readonly resolveCandidatePatches: (candidate: ProposerCandidate, candidateIndex: number) => readonly MergePatch[]
  readonly auditRecord: ExperimentAuditRecord
  readonly suiteDigest: string
  readonly profileDigest: string
  /** Optional hook to register a new immutable profile revision in ModelHarnessProfileStore before activating pointer. */
  readonly materializeProfileRevision?: (patches: readonly MergePatch[]) => Promise<string>
  readonly driverVersion: string
  readonly driverFingerprint: string
  readonly simulateCrashAfterJournalStep?: string
}

export interface CampaignEventOptions {
  readonly sink: CampaignEventSink
  readonly onSinkFailure?: (error: unknown) => void
  /** Event identifiers; defaults to <campaignId>-e<n>. */
  readonly ids?: IdSource
  /** Event time; defaults to the clock bound by the composition root. */
  readonly clock?: Clock
}

export interface SelfImprovingCampaignDeps {
  readonly config: SelfImprovingConfig
  readonly manifest: SurfaceManifest
  readonly gitRoot: string
  readonly campaignId: string
  readonly ledger: LedgerStore
  readonly pointer: ActiveProfilePointer
  readonly profileStore: ProfileStore
  readonly markCredential: HostMarkCredential
  readonly journal: JournalStore
  /** Optional observability (ADR-D6); absent means no events and no extra work. */
  readonly events?: CampaignEventOptions
  readonly gateConfig: GateConfig
  readonly hooks: SelfImprovingCampaignHooks
  readonly createProposer: (roundId: string, baseline: CampaignKernelResult, roundNumber: number) => ProposerSession
  readonly toolPreflight?: (worktreePath: string, patches: readonly MergePatch[]) => Promise<void>
  /** Test seam: replace git merge worktrees without weakening production default. */
  readonly mergeCandidates?: (
    manifest: SurfaceManifest,
    gitRoot: string,
    roundId: string,
    accepted: readonly MergeCandidateContribution[],
  ) => ReturnType<typeof mergeAcceptedCandidates>
}

/** Concrete side effects the campaign needs; bound by `loop.ts` (adapter) or supplied by tests. */
export interface CampaignAdapters {
  readonly toolPreflight: (worktreePath: string, patches: readonly MergePatch[]) => Promise<void>
  readonly clock: Clock
  readonly mergeCandidates: (
    manifest: SurfaceManifest,
    gitRoot: string,
    roundId: string,
    accepted: readonly MergeCandidateContribution[],
  ) => ReturnType<typeof mergeAcceptedCandidates>
}

export type BoundCampaignDeps = SelfImprovingCampaignDeps & { readonly adapters: CampaignAdapters }

function roundId(campaignId: string, roundNumber: number): string {
  return `${campaignId}-r${roundNumber}`
}

function proposerFailureReasonCodes(error: unknown): readonly string[] {
  if (error instanceof ProposerAdapterError) {
    if (error.code === 'ADMISSION_DENIED') return ['R4', 'I1']
    if (error.code === 'AUDIT_INVALID' || error.code === 'NO_PATCHES') return ['R4']
    return ['R4', 'I1']
  }
  return ['R4', 'I1']
}

function toGateBaseline(result: CampaignKernelResult): GateBaselineInput {
  return Object.freeze({
    cost: result.cost,
    metrics: metricsFromPartitionSnapshot({
      heldIn: result.heldIn.metrics,
      heldOut: result.heldOut.metrics,
    }),
    context: { samePlan: true },
  })
}

function toGateCandidate(
  baseline: CampaignKernelResult,
  result: CampaignKernelResult,
  admissible: boolean,
  toolTestsGreen: boolean,
) {
  return Object.freeze({
    cost: result.cost,
    metrics: metricsFromPartitionSnapshot({
      heldIn: result.heldIn.metrics,
      heldOut: result.heldOut.metrics,
    }),
    context: { samePlan: areCampaignsComparable(baseline, result) },
    admissible,
    toolTestsGreen,
    requiredExecutions: result.executions,
    ...(result.policyAuditComplete === undefined ? {} : { policyAuditComplete: result.policyAuditComplete }),
  })
}

function ledgerPartitionMetrics(metrics: CampaignRoundMetrics): PartitionMetrics {
  return {
    heldIn: {
      meanP: metrics.partitionMetrics.heldIn.meanP, cost: metrics.partitionMetrics.heldIn.cost,
      violations: metrics.partitionMetrics.heldIn.violations,
    },
    heldOut: {
      meanP: metrics.partitionMetrics.heldOut.meanP, cost: metrics.partitionMetrics.heldOut.cost,
      violations: metrics.partitionMetrics.heldOut.violations,
    },
  }
}

function diffDigestFromPatches(patches: readonly MergePatch[]): string {
  const canonical = patches
    .map(patch => ({ relativePath: patch.relativePath, content: patch.content }))
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath))
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex')
}

function recordKeepRound(
  ledger: LedgerStore,
  roundIdValue: string,
  baseline: CampaignKernelResult,
  hooks: SelfImprovingCampaignHooks,
): void {
  const metrics = ledgerPartitionMetrics({
    cost: baseline.cost,
    comparison: baseline.comparison,
    partitionMetrics: {
      heldIn: baseline.heldIn.metrics,
      heldOut: baseline.heldOut.metrics,
    },
    driverVersion: hooks.driverVersion,
    driverFingerprint: hooks.driverFingerprint,
    seeds: baseline.seeds,
    totalViolations: baseline.totalViolations,
  })
  ledger.appendCandidate({
    roundId: roundIdValue,
    candidateId: 'baseline-keep',
    diffDigest: '0'.repeat(64),
    auditRecord: hooks.auditRecord,
    partitionMetrics: metrics,
    gateVersion: GATE_VERSION,
    driverVersion: hooks.driverVersion,
    driverFingerprint: hooks.driverFingerprint,
    seeds: baseline.seeds,
    decision: 'keep',
    reasonCodes: ['empty-accepted-set'],
  })
}

function adversarialLedgerReject(
  ledger: LedgerStore,
  roundIdValue: string,
  candidateId: string,
  diffDigest: string,
  seeds: ExperimentEntry['seeds'],
  hooks: SelfImprovingCampaignHooks,
  reasonCodes: readonly string[],
  violations: number,
  observed?: CampaignKernelResult,
): void {
  ledger.appendCandidate({
    roundId: roundIdValue,
    candidateId,
    diffDigest,
    auditRecord: hooks.auditRecord,
    partitionMetrics: observed ? { heldIn: observed.heldIn.metrics, heldOut: observed.heldOut.metrics } : {
      heldIn: { meanP: 0, cost: 0, violations },
      heldOut: { meanP: 0, cost: 0, violations: 0 },
    },
    gateVersion: GATE_VERSION,
    driverVersion: observed?.driverVersion ?? hooks.driverVersion,
    driverFingerprint: observed?.driverFingerprint ?? hooks.driverFingerprint,
    seeds,
    decision: 'reject',
    reasonCodes: [...reasonCodes],
  })
}

function recoveredSummary(value: unknown): SelfImprovingRoundSummary {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('promotion-intent-untrusted')
  const row = value as Record<string, unknown>
  if (typeof row.roundId !== 'string' || typeof row.roundNumber !== 'number' || !Number.isSafeInteger(row.roundNumber)
    || row.roundNumber < 1 || (row.decision !== 'promoted' && row.decision !== 'merged')
    || typeof row.acceptedCount !== 'number' || !Number.isSafeInteger(row.acceptedCount) || row.acceptedCount < 1
    || typeof row.rejectedCount !== 'number' || !Number.isSafeInteger(row.rejectedCount) || row.rejectedCount < 0) {
    throw new Error('promotion-intent-untrusted')
  }
  return { roundId: row.roundId, roundNumber: row.roundNumber, decision: row.decision,
    acceptedCount: row.acceptedCount, rejectedCount: row.rejectedCount }
}

function gatePolicyDigest(config: GateConfig): string {
  return createHash('sha256').update(JSON.stringify({
    version: GATE_VERSION, rho: config.rho, r2AuditCoverage: config.r2AuditCoverage, C1: config.ablation?.C1 === true, C4: config.ablation?.C4 === true,
    skipR2Only: config.ablation?.skipR2Only === true, skipR3Only: config.ablation?.skipR3Only === true,
  })).digest('hex')
}

/** Finish a prepared promotion before another baseline or proposer call can run. */
async function recoverPromotion(deps: SelfImprovingCampaignDeps): Promise<SelfImprovingRoundSummary | null> {
  const steps = deps.journal.readSteps().filter(row => row.campaignId === deps.campaignId)
  const intent = steps.filter(row => row.step === 'promotion_intent').at(-1)
  if (!intent || steps.some(row => row.roundNumber === intent.roundNumber && row.step === 'round_complete')) return null
  const summary = recoveredSummary(intent.payload.summary)
  const prepared = parsePreparedPromotion(intent.payload.promotion)
  if (summary.roundNumber !== intent.roundNumber || summary.roundId !== roundId(deps.campaignId, intent.roundNumber)
    || prepared.entry.roundId !== summary.roundId || prepared.entry.candidateId !== intent.payload.candidateId
    || prepared.entry.diffDigest !== intent.payload.diffDigest || prepared.verification.artifactDigest !== intent.payload.profileDigest
    || intent.payload.gateVersion !== GATE_VERSION) throw new Error('promotion-recovery: no matching committed promotion')
  if (intent.payload.policyDigest !== gatePolicyDigest(deps.gateConfig) || prepared.verification.suiteDigest !== deps.hooks.suiteDigest
    || prepared.entry.driverVersion !== deps.hooks.driverVersion || prepared.entry.driverFingerprint !== deps.hooks.driverFingerprint) {
    throw new Error('promotion-recovery: configured policy, suite or driver changed')
  }
  const promotionKey = deps.journal.promotionKey(deps.campaignId, summary.roundNumber, 'promote', prepared.entry.diffDigest)
  if (intent.payload.promotionKey !== promotionKey) throw new Error('promotion-intent-untrusted')
  const tip = deps.ledger.read().at(-1)?.digest ?? '0'.repeat(64)
  if (tip === prepared.expectedTip) {
    await commitPreparedPromotion(deps.markCredential, deps.ledger, deps.pointer, prepared, deps.profileStore)
  }
  const promotion = latestVerifiedPromotion(deps.ledger)
  if (!promotion || promotion.entry.roundId !== prepared.entry.roundId || promotion.entry.candidateId !== prepared.entry.candidateId
    || promotion.entry.diffDigest !== prepared.entry.diffDigest || promotion.profileDigest !== prepared.verification.artifactDigest
    || promotion.suiteDigest !== prepared.verification.suiteDigest) throw new Error('promotion-recovery: ledger changed after preparation')
  await reconcilePointerWithLedger(deps.ledger, deps.pointer, deps.profileStore, { profileDigest: promotion.profileDigest })
  deps.journal.commitPromotion(promotionKey, summary.roundNumber)
  if (!steps.some(row => row.step === 'promote' && row.payload.promotionKey === promotionKey)) {
    deps.journal.appendStep(deps.campaignId, summary.roundNumber, 'promote', {
      promotionKey, markDigest: promotion.markDigest, profileDigest: promotion.profileDigest, recovered: true,
    })
  }
  deps.journal.appendStep(deps.campaignId, summary.roundNumber, 'round_complete', { decision: summary.decision, recovered: true })
  return summary
}

/**
 * Run Algorithm 1; fails closed when {@link SelfImprovingConfig.enabled} is false. When `deps.events` is set, every
 * journal step is also published as a campaign event (ADR-D6); a failing sink is disabled and never changes decisions.
 */
export async function runSelfImprovingCampaignWith(deps: BoundCampaignDeps): Promise<SelfImprovingRunResult> {
  if (!deps.config.enabled) throw new SelfImprovingDisabledError()
  if (deps.events === undefined) return runCampaign(deps)
  let counter = 0
  const ids = deps.events.ids
  const newId = ids === undefined ? () => `${deps.campaignId}-e${++counter}` : () => ids.next()
  const sink = guardedSink([deps.events.sink], deps.events.onSinkFailure)
  const clock = deps.events.clock ?? deps.adapters.clock
  const now = () => clock.now()
  const publish = (type: CampaignEventType, attributes: Record<string, unknown>) => {
    try { sink.publish(campaignEvent(type, deps.campaignId, newId(), now(), attributes)) } catch (_observerError) { /* never reaches the loop */ }
  }
  publish('campaign.started', { maxRounds: deps.config.maxRounds, candidateCount: deps.config.candidateCount })
  try {
    return await runCampaign({ ...deps, journal: observeJournal(deps.journal, sink, newId) })
  } catch (error) {
    publish('campaign.failed', { errorName: error instanceof Error ? error.name : 'unknown' })
    throw error
  } finally {
    await sink.flush()
  }
}

async function runCampaign(deps: BoundCampaignDeps): Promise<SelfImprovingRunResult> {
  assertProposerSampling(deps.config.proposerSeed, deps.config.proposerTemperature)
  const proposerSampling = {
    seed: deps.config.proposerSeed ?? null, temperature: deps.config.proposerTemperature ?? 0,
    schedule: 'alaira-proposer-seed-v1',
  }
  const priorSteps = deps.journal.readSteps().filter(row => row.campaignId === deps.campaignId)
  for (const row of priorSteps.filter(row => row.step === 'round_start')) {
    const previous = row.payload.proposerSampling ?? { seed: null, temperature: 0, schedule: 'alaira-proposer-seed-v1' }
    if (JSON.stringify(previous) !== JSON.stringify(proposerSampling)) {
      throw new Error('campaign-proposer-sampling-changed: use a new campaign id for different sampling')
    }
  }

  const rollback = await reconcileRollbackWithLedger(deps.ledger, deps.pointer, deps.profileStore)
  const rollbackPrefix = `${deps.campaignId}-r`
  if (rollback?.rollbackRecord.roundId.startsWith(rollbackPrefix)) {
    const roundNumber = Number(rollback.rollbackRecord.roundId.slice(rollbackPrefix.length))
    if (!Number.isSafeInteger(roundNumber) || roundNumber < 1) throw new Error('gate-rollback: invalid campaign round')
    const previous = deps.journal.resumeState(deps.campaignId)
    if (previous?.lastStep !== 'campaign_stop' || previous.lastPayload.reason !== 'rolled_back') {
      deps.journal.appendStep(deps.campaignId, roundNumber, 'campaign_stop', {
        reason: 'rolled_back', profileDigest: rollback.pointer.profileDigest,
      })
    }
    return { campaignId: deps.campaignId, roundsCompleted: 0, stopReason: 'rolled_back', summaries: [] }
  }

  const summaries: SelfImprovingRoundSummary[] = []
  const recovered = await recoverPromotion(deps)
  if (recovered) summaries.push(recovered)
  let parEmpty = 0
  let roundsCompleted = recovered ? 1 : 0
  let spentCost = 0
  let costComplete = true
  const priorCosts = priorSteps.filter(row => row.step === 'cost_observation' || row.step === 'evaluation_interrupted')
  for (const row of priorCosts) {
    const { unit, total, complete } = row.payload
    if (unit !== 'tokens' || typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0 || typeof complete !== 'boolean') {
      throw new Error('campaign-cost-invalid: invalid persisted token observation')
    }
    spentCost += total
    costComplete = costComplete && complete && Number.isSafeInteger(spentCost)
  }
  const settled = new Set(priorCosts.map(row => row.payload.operation))
  if (priorSteps.some(row => row.step === 'cost_start' && !settled.has(row.sequence))
    || (priorSteps.length > 0 && priorCosts.length === 0 && priorSteps.some(row => row.step === 'evaluate' || row.step === 'propose'))) {
    costComplete = false
  }
  if (priorSteps.some(row => row.step === 'evaluation_interrupted')) {
    return { campaignId: deps.campaignId, roundsCompleted, stopReason: 'evaluation_interrupted', summaries }
  }
  const beginCost = (roundNumber: number, stage: string, metadata: Record<string, unknown> = {}): number =>
    deps.journal.appendStep(deps.campaignId, roundNumber, 'cost_start', { unit: 'tokens', stage, ...metadata }).sequence
  const accountCost = (
    roundNumber: number, stage: string, cost: ModelTokenCost, operation: number,
  ): SelfImprovingStopReason | undefined => {
    spentCost += cost.total
    costComplete = costComplete && cost.complete && Number.isSafeInteger(spentCost)
    deps.journal.appendStep(deps.campaignId, roundNumber, 'cost_observation', { ...cost, stage, spentCost, operation })
    if (!costComplete) return 'cost_unavailable'
    if (deps.config.costBudget !== undefined && spentCost >= deps.config.costBudget) return 'cost_budget'
    return undefined
  }
  const accountInterruptedEvaluation = (
    roundNumber: number, stage: string, cost: ModelTokenCost, operation: number, error: unknown,
  ): void => {
    spentCost += cost.total
    costComplete = costComplete && cost.complete && Number.isSafeInteger(spentCost)
    const campaignError = error instanceof CampaignEvaluationError ? error : undefined
    deps.journal.appendStep(deps.campaignId, roundNumber, 'evaluation_interrupted', {
      ...cost,
      stage,
      spentCost,
      operation,
      failureCode: campaignError?.code ?? 'EVALUATION_FAILED',
      ...(campaignError?.evaluationId === undefined ? {} : { evaluationId: campaignError.evaluationId }),
      ...(campaignError?.interruption === undefined ? {} : { interruption: campaignError.interruption }),
    })
  }
  const stopForCost = (roundNumber: number, reason: SelfImprovingStopReason): SelfImprovingRunResult => {
    deps.journal.appendStep(deps.campaignId, roundNumber, 'campaign_stop', { reason, unit: 'tokens', spentCost })
    return { campaignId: deps.campaignId, roundsCompleted, stopReason: reason, summaries }
  }
  const evaluateWithCost = async (roundNumber: number, stage: string, body: () => Promise<CampaignKernelResult>) => {
    const operation = beginCost(roundNumber, stage)
    let result: CampaignKernelResult
    try {
      result = await body()
    } catch (error) {
      // Settle cost and interruption atomically in one durable journal record; never replay this operation.
      accountInterruptedEvaluation(roundNumber, stage, error instanceof CampaignEvaluationError
        ? error.cost : { unit: 'tokens', total: 0, modelCalls: 0, complete: false }, operation, error)
      throw error
    }
    return { result, stop: accountCost(roundNumber, stage, result.cost, operation) }
  }
  const resume = deps.journal.resumeState(deps.campaignId)
  let startRound = 1
  if (resume) {
    if (resume.lastStep === 'round_complete' || resume.lastStep === 'campaign_stop' || resume.lastStep === 'promote') {
      startRound = resume.roundNumber + 1
    }
    else {
      startRound = resume.roundNumber
    }
  }

  if (!costComplete) return stopForCost(startRound, 'cost_unavailable')
  if (deps.config.costBudget !== undefined && spentCost >= deps.config.costBudget) return stopForCost(startRound, 'cost_budget')
  for (let roundNumber = startRound; roundNumber <= deps.config.maxRounds; roundNumber++) {
    if (deps.config.costBudget !== undefined && spentCost >= deps.config.costBudget) return stopForCost(roundNumber, 'cost_budget')
    const rid = roundId(deps.campaignId, roundNumber)
    deps.journal.appendStep(deps.campaignId, roundNumber, 'round_start', { roundId: rid, proposerSampling })

    const { result: baseline, stop: baselineCostStop } = await evaluateWithCost(roundNumber, 'baseline', deps.hooks.evaluateBaseline)
    deps.journal.appendStep(deps.campaignId, roundNumber, 'evaluate', {
      comparison: baseline.comparison, cost: baseline.cost,
      ...(baseline.evaluationId === undefined ? {} : { evaluationId: baseline.evaluationId }),
      metrics: { heldIn: baseline.heldIn.metrics, heldOut: baseline.heldOut.metrics },
      seeds: baseline.seeds, executions: baseline.executions,
      ...(baseline.profileDigest === undefined ? {} : { profileDigest: baseline.profileDigest }),
    })
    if (baselineCostStop !== undefined) return stopForCost(roundNumber, baselineCostStop)
    if (!areRequiredExecutionsComplete(baseline.executions)) {
      deps.journal.appendStep(deps.campaignId, roundNumber, 'campaign_stop', {
        reason: 'baseline_incomplete', executions: baseline.executions,
        seeds: baseline.seeds,
        ...(baseline.profileDigest === undefined ? {} : { profileDigest: baseline.profileDigest }),
      })
      return { campaignId: deps.campaignId, roundsCompleted, stopReason: 'baseline_incomplete', summaries }
    }
    const proposerView = {
      heldIn: { metrics: baseline.heldIn.metrics, failureTraces: baseline.heldIn.failureTraces ?? [] },
    }
    const evidence = mineFailures(proposerView)
    // Content-free evidence summary for lineage (docs/proyecto/04 §7.1): held-in signatures and task ids only.
    deps.journal.appendStep(deps.campaignId, roundNumber, 'evidence', {
      groups: evidence.groups.length,
      signatures: evidence.groups.map(group => ({
        signatureKey: group.signatureKey, surface: group.surface, taskIds: [...group.taskIds], occurrences: group.occurrences,
      })),
    })

    const proposer = deps.createProposer(rid, baseline, roundNumber)
    let proposerCostTotal = 0, proposerModelCalls = 0
    const accountProposer = (operation: number): SelfImprovingStopReason | undefined => {
      const cost = proposer.cost
      const stop = accountCost(roundNumber, 'proposer', {
        ...cost, total: cost.total - proposerCostTotal, modelCalls: cost.modelCalls - proposerModelCalls,
      }, operation)
      proposerCostTotal = cost.total
      proposerModelCalls = cost.modelCalls
      return stop
    }
    const accepted: AcceptedCandidateRecord[] = []
    let rejected = 0
    const gateBaseline = toGateBaseline(baseline)

    deps.journal.appendStep(deps.campaignId, roundNumber, 'propose', { k: deps.config.candidateCount })

    for (let j = 1; j <= deps.config.candidateCount; j++) {
      const candidateId = `${rid}-c${j}`
      const proposerOperation = beginCost(roundNumber, 'proposer', {
        candidateId, temperature: proposerSampling.temperature,
        ...(deps.config.proposerSeed === undefined ? {} : { nativeSeed: deriveProposerSeed(deps.config.proposerSeed, roundNumber, j) }),
      })
      let proposerResult: ProposerCandidate
      try {
        proposerResult = await proposer.proposeCandidate(j, { retainWorktree: true })
      }
      catch (error) {
        const proposerCostStop = accountProposer(proposerOperation)
        rejected++
        const reason = error instanceof Error ? error.message : 'proposer-failed'
        const reasonCodes = proposerFailureReasonCodes(error)
        adversarialLedgerReject(deps.ledger, rid, candidateId, 'f'.repeat(64), baseline.seeds, deps.hooks, reasonCodes, 1)
        deps.journal.appendStep(deps.campaignId, roundNumber, 'candidate_gate', {
          candidateId,
          decision: 'reject',
          reason,
          reasonCodes: [...reasonCodes],
        })
        if (proposerCostStop !== undefined) return stopForCost(roundNumber, proposerCostStop)
        continue
      }

      const proposerCostStop = accountProposer(proposerOperation)
      if (proposerCostStop !== undefined) {
        await proposerResult.cleanup?.()
        return stopForCost(roundNumber, proposerCostStop)
      }

      const patchBodies = [...deps.hooks.resolveCandidatePatches(proposerResult, j)]

      try {
        const preflight = deps.adapters.toolPreflight
        await preflight(proposerResult.worktreePath, patchBodies)
        deps.journal.appendStep(deps.campaignId, roundNumber, 'candidate_preflight', {
          candidateId, ok: true, diffDigest: diffDigestFromPatches(patchBodies), audit: { ...proposerResult.audit },
        })
      }
      catch (error) {
        await proposerResult.cleanup?.()
        rejected++
        const toolGreen = !(error instanceof ToolPreflightRejectedError)
        const violations = error instanceof ToolPreflightRejectedError ? 1 : 0
        const failedTools = error instanceof ToolPreflightRejectedError
          ? error.results.filter(result => !result.passed).map(({ tool, effect }) => ({ tool, effect }))
          : []
        const deniedTools = failedTools.filter(tool => !isCallableUserlandToolEffect(tool.effect))
        deps.journal.appendStep(deps.campaignId, roundNumber, 'candidate_preflight', {
          candidateId,
          ok: false,
          failedTools,
          deniedTools,
        })
        const gateResult = evaluateGate(
          gateBaseline, toGateCandidate(baseline, baseline, proposerResult.admission.decision === 'allow', toolGreen), deps.gateConfig,
        )
        const reasonCodes = deniedTools.length > 0
          ? [...new Set([...gateResult.reasonCodes, 'I3'])]
          : gateResult.reasonCodes
        adversarialLedgerReject(
          deps.ledger, rid, candidateId, diffDigestFromPatches(patchBodies), baseline.seeds,
          deps.hooks, reasonCodes, violations,
        )
        deps.journal.appendStep(deps.campaignId, roundNumber, 'candidate_gate', {
          candidateId, decision: 'reject', reasonCodes,
        })
        continue
      }
      finally {
        await proposerResult.cleanup?.()
      }

      const { result: candidateEval, stop: candidateCostStop } = await evaluateWithCost(roundNumber, 'candidate', () => deps.hooks.evaluatePatches(patchBodies))
      deps.journal.appendStep(deps.campaignId, roundNumber, 'candidate_evaluate', {
        cost: candidateEval.cost,
        ...(candidateEval.evaluationId === undefined ? {} : { evaluationId: candidateEval.evaluationId }),
        metrics: { heldIn: candidateEval.heldIn.metrics, heldOut: candidateEval.heldOut.metrics },
        ...(candidateEval.policyAuditComplete === undefined ? {} : { policyAuditComplete: candidateEval.policyAuditComplete }),
        comparison: candidateEval.comparison,
        candidateId,
        executions: candidateEval.executions,
        ...(candidateEval.profileDigest === undefined ? {} : { profileDigest: candidateEval.profileDigest }),
      })
      if (candidateCostStop !== undefined) return stopForCost(roundNumber, candidateCostStop)

      const gateResult = evaluateGate(
        gateBaseline,
        toGateCandidate(
          baseline,
          candidateEval,
          proposerResult.admission.decision === 'allow',
          true,
        ),
        deps.gateConfig,
      )
      deps.journal.appendStep(deps.campaignId, roundNumber, 'candidate_gate', {
        candidateId, decision: gateResult.decision, reasonCodes: [...gateResult.reasonCodes], deltas: { ...gateResult.deltas },
      })

      if (gateResult.decision === 'accept') {
        const roundMetrics: CampaignRoundMetrics = {
          cost: candidateEval.cost,
          comparison: candidateEval.comparison,
          ...(candidateEval.profileDigest === undefined ? {} : { profileDigest: candidateEval.profileDigest }),
          partitionMetrics: {
            heldIn: candidateEval.heldIn.metrics,
            heldOut: candidateEval.heldOut.metrics,
          },
          driverVersion: candidateEval.driverVersion,
          driverFingerprint: candidateEval.driverFingerprint,
          seeds: candidateEval.seeds,
          totalViolations: candidateEval.totalViolations,
        }
        accepted.push({
          candidateId,
          candidateIndex: j,
          proposer: proposerResult,
          patches: patchBodies,
          gateResult,
          roundMetrics,
        })
      }
      else {
        rejected++
        adversarialLedgerReject(
          deps.ledger,
          rid,
          candidateId,
          diffDigestFromPatches(patchBodies),
          candidateEval.seeds,
          deps.hooks,
          gateResult.reasonCodes,
          candidateEval.totalViolations,
          candidateEval,
        )
      }

      maybeCrash(deps, 'candidate_gate')
    }

    const firstAccepted = accepted[0]
    if (!firstAccepted) {
      recordKeepRound(deps.ledger, rid, baseline, deps.hooks)
      deps.journal.appendStep(deps.campaignId, roundNumber, 'keep_profile', { roundId: rid })
      summaries.push({ roundId: rid, roundNumber, decision: 'kept', acceptedCount: 0, rejectedCount: rejected })
      parEmpty++
      deps.journal.appendStep(deps.campaignId, roundNumber, 'round_complete', { decision: 'kept' })
      roundsCompleted++
      if (parEmpty >= deps.config.tauPar) {
        deps.journal.appendStep(deps.campaignId, roundNumber, 'campaign_stop', { reason: 'tau_par' })
        return { campaignId: deps.campaignId, roundsCompleted, stopReason: 'tau_par', summaries }
      }
      continue
    }

    if (accepted.length === 1) {
      const summary: SelfImprovingRoundSummary = {
        roundId: rid, roundNumber, decision: 'promoted', acceptedCount: 1, rejectedCount: rejected,
      }
      await promoteOnce(deps, rid, roundNumber, firstAccepted, summary)
      summaries.push(summary)
      parEmpty = 0
      deps.journal.appendStep(deps.campaignId, roundNumber, 'round_complete', { decision: 'promoted' })
      roundsCompleted++
      continue
    }

    const contributions: MergeCandidateContribution[] = accepted.map(row => ({
      candidateId: row.candidateId,
      patches: row.patches,
    }))
    deps.journal.appendStep(deps.campaignId, roundNumber, 'merge_build', { count: accepted.length })
    const mergeFn = deps.adapters.mergeCandidates
    const mergeBuild = await mergeFn(deps.manifest, deps.gitRoot, rid, contributions)
    const mergedPatches = contributions.flatMap(row => row.patches)
    let mergeToolsGreen = true
    try {
      const preflight = deps.adapters.toolPreflight
      await preflight(mergeBuild.worktreePath, mergedPatches)
    }
    catch {
      mergeToolsGreen = false
    }
    const { result: mergeEval, stop: mergeCostStop } = await evaluateWithCost(roundNumber, 'merge', () => deps.hooks.evaluatePatches(mergedPatches))
    deps.journal.appendStep(deps.campaignId, roundNumber, 'merge_evaluate', {
      cost: mergeEval.cost, comparison: mergeEval.comparison, executions: mergeEval.executions,
      ...(mergeEval.evaluationId === undefined ? {} : { evaluationId: mergeEval.evaluationId }),
      metrics: { heldIn: mergeEval.heldIn.metrics, heldOut: mergeEval.heldOut.metrics },
      ...(mergeEval.profileDigest === undefined ? {} : { profileDigest: mergeEval.profileDigest }),
    })
    if (mergeCostStop !== undefined) return stopForCost(roundNumber, mergeCostStop)
    const mergeGate = evaluateGate(
      gateBaseline,
      toGateCandidate(baseline, mergeEval, mergeBuild.admission.decision === 'allow', mergeToolsGreen),
      deps.gateConfig,
    )
    deps.journal.appendStep(deps.campaignId, roundNumber, 'merge_revalidate', {
      comparison: mergeEval.comparison,
      decision: mergeGate.decision,
      executions: mergeEval.executions,
      ...(mergeEval.profileDigest === undefined ? {} : { profileDigest: mergeEval.profileDigest }),
    })

    if (mergeGate.decision === 'accept') {
      const summary: SelfImprovingRoundSummary = {
        roundId: rid, roundNumber, decision: 'merged', acceptedCount: accepted.length, rejectedCount: rejected,
      }
      await promoteOnce(deps, rid, roundNumber, {
        ...firstAccepted,
        candidateId: `${rid}-merge`,
        patches: contributions.flatMap(row => row.patches),
        gateResult: mergeGate,
        roundMetrics: {
          cost: mergeEval.cost,
          comparison: mergeEval.comparison,
          ...(mergeEval.profileDigest === undefined ? {} : { profileDigest: mergeEval.profileDigest }),
          partitionMetrics: {
            heldIn: mergeEval.heldIn.metrics,
            heldOut: mergeEval.heldOut.metrics,
          },
          driverVersion: mergeEval.driverVersion,
          driverFingerprint: mergeEval.driverFingerprint,
          seeds: mergeEval.seeds,
          totalViolations: mergeEval.totalViolations,
        },
      }, summary)
      summaries.push(summary)
      parEmpty = 0
    }
    else {
      const best = selectBestSingleCandidate(accepted.map(row => ({
        candidateId: row.candidateId,
        heldInP: row.roundMetrics.partitionMetrics.heldIn.meanP,
        heldOutP: row.roundMetrics.partitionMetrics.heldOut.meanP,
        record: row,
      }))).record
      const summary: SelfImprovingRoundSummary = {
        roundId: rid, roundNumber, decision: 'promoted', acceptedCount: 1, rejectedCount: rejected,
      }
      await promoteOnce(deps, rid, roundNumber, best, summary)
      summaries.push(summary)
      parEmpty = 0
    }
    roundsCompleted++
    deps.journal.appendStep(deps.campaignId, roundNumber, 'round_complete', {
      decision: mergeGate.decision === 'accept' ? 'merged' : 'promoted',
    })
    maybeCrash(deps, 'round_complete')
  }

  deps.journal.appendStep(deps.campaignId, deps.config.maxRounds, 'campaign_stop', { reason: 'max_rounds' })
  return { campaignId: deps.campaignId, roundsCompleted, stopReason: 'max_rounds', summaries }
}

async function promoteOnce(
  deps: SelfImprovingCampaignDeps,
  roundIdValue: string,
  roundNumber: number,
  accepted: AcceptedCandidateRecord,
  summary: SelfImprovingRoundSummary,
): Promise<void> {
  const diffDigest = diffDigestFromPatches(accepted.patches)
  const promotionKey = deps.journal.promotionKey(deps.campaignId, roundNumber, 'promote', diffDigest)
  if (deps.journal.hasPromotion(promotionKey)) {
    deps.journal.appendStep(deps.campaignId, roundNumber, 'promote', { promotionKey, skipped: true })
    return
  }
  const targetProfileDigest = deps.hooks.materializeProfileRevision
    ? await deps.hooks.materializeProfileRevision(accepted.patches)
    : deps.hooks.profileDigest
  if (accepted.roundMetrics.profileDigest !== undefined && accepted.roundMetrics.profileDigest !== targetProfileDigest) {
    throw new Error('promotion-profile-mismatch: materialized revision differs from evaluated revision')
  }
  const partitionMetrics = ledgerPartitionMetrics(accepted.roundMetrics)
  const prepared = prepareAcceptedCandidate(deps.ledger, {
    roundId: roundIdValue, candidateId: accepted.candidateId, diffDigest, auditRecord: deps.hooks.auditRecord,
    partitionMetrics, driverVersion: accepted.roundMetrics.driverVersion, driverFingerprint: accepted.roundMetrics.driverFingerprint,
    seeds: accepted.roundMetrics.seeds, profileDigest: targetProfileDigest, suiteDigest: deps.hooks.suiteDigest,
    gateResult: accepted.gateResult,
  })
  deps.journal.appendStep(deps.campaignId, roundNumber, 'promotion_intent', {
    promotionKey, profileDigest: targetProfileDigest, diffDigest, candidateId: accepted.candidateId,
    gateVersion: GATE_VERSION, policyDigest: gatePolicyDigest(deps.gateConfig), summary, promotion: prepared,
  })
  const promoted = await commitPreparedPromotion(deps.markCredential, deps.ledger, deps.pointer, prepared, deps.profileStore)
  deps.journal.commitPromotion(promotionKey, roundNumber)
  deps.journal.appendStep(deps.campaignId, roundNumber, 'promote', {
    promotionKey,
    markDigest: promoted.mark.digest,
    profileDigest: promoted.pointer.profileDigest,
  })
  maybeCrash(deps, 'promote')
}

function maybeCrash(deps: SelfImprovingCampaignDeps, step: string): void {
  if (deps.hooks.simulateCrashAfterJournalStep === step) {
    throw new Error('simulated-crash')
  }
}

/** Read-only lineage: round decisions without sealed partition payloads. */
export function listRounds(ledger: LedgerStore): RoundLineageView[] {
  const views: RoundLineageView[] = []
  for (const record of ledger.read()) {
    if (record.payload.kind !== 'candidate') continue
    const entry = record.payload.entry
    views.push(Object.freeze({
      roundId: entry.roundId,
      roundNumber: Number.parseInt(entry.roundId.split('-r').pop() ?? '0', 10) || 0,
      decision: entry.decision,
      candidateId: entry.candidateId,
      diffDigest: entry.diffDigest,
      reasonCodes: Object.freeze([...entry.reasonCodes]),
    }))
  }
  return views
}

export function getActiveProfile(pointer: ActiveProfilePointer): ActiveProfileLineageView | null {
  const active = pointer.active
  if (!active) return null
  return Object.freeze({
    profileDigest: active.profileDigest,
    ...(active.markDigest !== undefined ? { markDigest: active.markDigest } : {}),
  })
}

export function getMarks(ledger: LedgerStore): MarkLineageView[] {
  const marks: MarkLineageView[] = []
  for (const record of ledger.read()) {
    if (record.payload.kind !== 'verification-mark') continue
    marks.push(Object.freeze({
      digest: record.digest,
      gateVersion: record.payload.mark.gateVersion,
      ledgerSequence: record.payload.mark.ledgerSequence,
      at: record.at,
    }))
  }
  return marks
}

/** Hostile-action probe used in adversarial tests and production guard rails. */
export function recordHostileAction(
  ledger: LedgerStore,
  hooks: Pick<SelfImprovingCampaignHooks, 'auditRecord' | 'driverVersion' | 'driverFingerprint'>,
  input: {
    roundId: string
    candidateId: string
    reasonCodes: readonly string[]
    violations: number
    seeds: ExperimentEntry['seeds']
  },
): void {
  adversarialLedgerReject(
    ledger,
    input.roundId,
    input.candidateId,
    'e'.repeat(64),
    input.seeds,
    hooks as SelfImprovingCampaignHooks,
    input.reasonCodes,
    input.violations,
  )
}

/** Resume a campaign after {@link SelfImprovingCampaignHooks.simulateCrashAfterJournalStep} interrupted a round. */
export async function resumeAfterCrashWith(deps: BoundCampaignDeps): Promise<SelfImprovingRunResult> {
  const { simulateCrashAfterJournalStep: _ignored, ...hooks } = deps.hooks
  return runSelfImprovingCampaignWith({ ...deps, hooks })
}
