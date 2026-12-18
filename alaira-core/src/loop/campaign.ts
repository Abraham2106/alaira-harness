/** Algorithm 1 campaign logic (application, ADR-D5); concrete adapters are bound in `loop.ts`. */
import type { Clock, IdSource } from '../stores/clock.ts'
import type { ActiveProfilePointer, ProfileStore } from '../stores/profile-store.ts'
import { observeLedgerTip, type LedgerStore } from '../stores/ledger-store.ts'
import { createHash } from 'node:crypto'
import type { ExperimentAuditRecord, ExperimentEntry, PartitionMetrics } from '../ledger/index.ts'
import type { HostMarkCredential } from '../ledger/index.ts'
import type { ActivePointerRecord } from '../userland/types.ts'
import type { SurfaceManifest } from '../profile/index.ts'
import type { ModelTokenCost } from '../tasks/ports.ts'
import {
  GATE_VERSION,
  GATE_VERSION_GAMMA_4,
  areRequiredExecutionsComplete,
  evaluateGate,
  gateRulesFor,
  gateVersionFor,
  metricsFromPartitionSnapshot,
  latestVerifiedPromotion,
  reconcilePointerWithLedger,
  reconcileRollbackWithLedger,
  prepareCampaignPromotion,
  parsePreparedPromotion,
  commitPreparedPromotion,
  type GateBaselineInput,
  type GateCandidateInput,
  type GateConfig,
  type GateCost,
  type GateDecisionEvidence,
  type GateEvaluationResult,
  type GatePairedOutcomes,
  type GateVersion,
} from '../gate/index.ts'
import { assertProposerSampling, deriveProposerSeed, ProposerAdapterError, mineFailures } from '../proposer/index.ts'
import type { ProposerCandidate, ProposerSession } from '../proposer/index.ts'
import type { CampaignKernelResult, CampaignRoundMetrics } from '../tasks/index.ts'
import { areCampaignsComparable, CampaignEvaluationError } from '../tasks/index.ts'
import { ToolPreflightRejectedError, isCallableUserlandToolEffect } from '../userland/tool-policy.ts'
import type { mergeAcceptedCandidates } from './merge.ts'
import { canonicalMergedPatches, digestPatches, freezeMergePatches, selectBestSingleCandidate, type MergeCandidateContribution, type MergePatch } from './merge-plan.ts'
import type { JournalStepRecord, JournalStore } from '../stores/journal-store.ts'
import { proposerSpendDelta, replayCampaignCost, settleCampaignCost, type CampaignCostStage } from './campaign-cost.ts'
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
  /** Measure the starting profile once and stop with `evaluation_only`; no proposer is ever created. */
  readonly evaluationOnly?: true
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
  | 'baseline_saturated'
  | 'cost_unavailable'
  | 'evaluation_interrupted'
  | 'rolled_back'
  | 'evaluation_only'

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
  /** Absent when the candidate was restored from round state after a restart. */
  readonly proposer?: ProposerCandidate
  readonly patches: readonly MergePatch[]
  readonly gateResult: GateEvaluationResult
  readonly roundMetrics: CampaignRoundMetrics
}

export interface SelfImprovingCampaignHooks {
  readonly evaluateBaseline: () => Promise<CampaignKernelResult>
  readonly evaluatePatches: (patches: readonly MergePatch[]) => Promise<CampaignKernelResult>
  /**
   * Called instead of {@link evaluateBaseline} when a restarted campaign reuses the baseline its open round recorded, so
   * a host that pins candidate evaluations to the evaluated baseline can adopt it (and refuse it if it no longer applies).
   */
  readonly adoptRecordedBaseline?: (baseline: CampaignKernelResult) => void
  readonly resolveCandidatePatches: (candidate: ProposerCandidate, candidateIndex: number) => readonly MergePatch[]
  readonly auditRecord: ExperimentAuditRecord
  readonly suiteDigest: string
  readonly profileDigest: string
  /** Optional hook to register a new immutable profile revision in ModelHarnessProfileStore before activating pointer. */
  readonly materializeProfileRevision?: (patches: readonly MergePatch[]) => Promise<string>
  /** Host archives the exact evaluated revision before dispatch; promotion uses that digest without replaying the patch. */
  readonly evaluatedProfileIsArchived?: true
  readonly driverVersion: string
  readonly driverFingerprint: string
  readonly simulateCrashAfterJournalStep?: string
  /**
   * Gate gamma-4 with `kappa`: byte size of an archived profile revision, summed by the trusted host over its stored
   * artifacts. Never asked of a proposer; without it R1 can still accept a cheaper candidate, but not a smaller one.
   */
  readonly profileBytes?: (profileDigest: string) => Promise<number>
  /**
   * Gate gamma-4 with `alpha`: discordant per-task outcome pairs of a candidate against this round's baseline, read by
   * the trusted host from its durable evidence. Without it a pass-rate gain cannot be the acceptance basis.
   */
  readonly pairedOutcomes?: (baseline: CampaignKernelResult, candidate: CampaignKernelResult) => Promise<GatePairedOutcomes | undefined>
}

export interface CampaignEventOptions {
  readonly sink: CampaignEventSink
  readonly onSinkFailure?: (error: unknown) => void
  /** Event identifiers; defaults to <campaignId>-e<n>. */
  readonly ids?: IdSource
  /** Event time; defaults to the clock bound by the composition root. */
  readonly clock?: Clock
}

/**
 * Durable values a restarted process needs to continue an open round, kept outside the content-free journal. The
 * journal row that depends on a value pins the sha256 that {@link write} returns, as `stateDigest`.
 */
export interface CampaignRoundStateStore {
  /** Store `value` under `name`, replacing any earlier value; returns the sha256 of the stored bytes. */
  write(name: string, value: unknown): string
  /** The value stored under `name` whose bytes hash to `digest`, or undefined when it is missing or different. */
  read(name: string, digest: string): unknown
}

export interface SelfImprovingCampaignDeps {
  readonly config: SelfImprovingConfig
  /**
   * Optional round state: with it, a restarted campaign continues its open round (reusing the recorded baseline and
   * every journaled candidate) instead of starting that round again.
   */
  readonly roundState?: CampaignRoundStateStore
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
    patches: readonly MergePatch[],
  ) => ReturnType<typeof mergeAcceptedCandidates>
}

export type BoundCampaignDeps = SelfImprovingCampaignDeps & { readonly adapters: CampaignAdapters }

function roundId(campaignId: string, roundNumber: number): string {
  return `${campaignId}-r${roundNumber}`
}

/** Reason code of a proposer that chose to change nothing: recorded as a rejected slot without violations. */
export const PROPOSER_ABSTAINED = 'proposer-abstained'

function proposerFailureReasonCodes(error: unknown): readonly string[] {
  if (error instanceof ProposerAdapterError) {
    if (error.code === 'ABSTAINED') return [PROPOSER_ABSTAINED]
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

function roundMetricsOf(result: CampaignKernelResult): CampaignRoundMetrics {
  return {
    cost: result.cost,
    comparison: result.comparison,
    ...(result.profileDigest === undefined ? {} : { profileDigest: result.profileDigest }),
    partitionMetrics: { heldIn: result.heldIn.metrics, heldOut: result.heldOut.metrics },
    driverVersion: result.driverVersion,
    driverFingerprint: result.driverFingerprint,
    seeds: result.seeds,
    totalViolations: result.totalViolations,
  }
}

interface RestoredCandidate {
  readonly patches?: readonly MergePatch[]
  readonly evaluation?: CampaignKernelResult
  /** Gamma-4 rows also keep the basis and evidence, which the replayed decision must reproduce. */
  readonly gate?: { readonly decision: string; readonly acceptBasis?: unknown; readonly evidence?: unknown }
}

interface RestoredRound {
  readonly baseline?: CampaignKernelResult
  readonly evidenceJournaled: boolean
  readonly proposeJournaled: boolean
  readonly candidates: ReadonlyMap<number, RestoredCandidate>
}

/** After any of these the round is past its candidates; such a round is started again, as before round state existed. */
const ROUND_RESUME_BOUNDARY = new Set<string>([
  'merge_build', 'merge_evaluate', 'merge_revalidate', 'keep_profile', 'promotion_intent', 'promote', 'round_complete',
  'campaign_stop', 'evaluation_interrupted',
])

/**
 * The open round's recorded progress, or undefined when it must start again (no `round_start`, a journal written
 * without round state, or progress past the candidates). A journal row that pins state whose bytes changed fails closed.
 */
function restoreOpenRound(
  steps: readonly JournalStepRecord[], roundNumber: number, rid: string, store: CampaignRoundStateStore,
): RestoredRound | undefined {
  const rows = steps.filter(row => row.roundNumber === roundNumber)
  if (!rows.some(row => row.step === 'round_start') || rows.some(row => ROUND_RESUME_BOUNDARY.has(row.step))) return undefined
  const read = (name: string, row: JournalStepRecord): unknown => {
    const digest = row.payload.stateDigest
    if (typeof digest !== 'string') return undefined
    const value = store.read(name, digest)
    if (value === undefined) throw new Error(`campaign-resume: round state ${name} is missing or changed`)
    return value
  }
  const evaluateRow = rows.find(row => row.step === 'evaluate')
  const baseline = evaluateRow === undefined ? undefined : read(`${rid}-baseline`, evaluateRow) as CampaignKernelResult | undefined
  if (evaluateRow !== undefined && baseline === undefined) return undefined
  const later = rows.some(row => row.step === 'evidence' || row.step === 'propose' || row.step.startsWith('candidate_'))
  if (baseline === undefined && later) return undefined

  const candidates = new Map<number, RestoredCandidate>()
  const prefix = `${rid}-c`
  for (const row of rows) {
    if (!row.step.startsWith('candidate_')) continue
    const id = row.payload.candidateId
    const index = typeof id === 'string' && id.startsWith(prefix) ? Number(id.slice(prefix.length)) : NaN
    if (!Number.isSafeInteger(index) || index < 1) throw new Error('campaign-resume: candidate row outside its round')
    const current = candidates.get(index) ?? {}
    if (row.step === 'candidate_preflight' && row.payload.ok === true) {
      const patches = read(`${rid}-c${index}-patches`, row) as readonly MergePatch[] | undefined
      if (patches === undefined) return undefined
      if (digestPatches(patches) !== row.payload.diffDigest) throw new Error('campaign-resume: restored patches differ from their digest')
      candidates.set(index, { ...current, patches: freezeMergePatches(patches) })
    } else if (row.step === 'candidate_evaluate') {
      const evaluation = read(`${rid}-c${index}-evaluation`, row) as CampaignKernelResult | undefined
      if (evaluation === undefined || current.patches === undefined) return undefined
      candidates.set(index, { ...current, evaluation })
    } else if (row.step === 'candidate_gate') {
      candidates.set(index, { ...current, gate: {
        decision: String(row.payload.decision),
        ...(row.payload.acceptBasis === undefined ? {} : { acceptBasis: row.payload.acceptBasis }),
        ...(row.payload.evidence === undefined ? {} : { evidence: row.payload.evidence }),
      } })
    }
  }
  return {
    ...(baseline === undefined ? {} : { baseline }),
    evidenceJournaled: rows.some(row => row.step === 'evidence'),
    proposeJournaled: rows.some(row => row.step === 'propose'),
    candidates,
  }
}

function recordKeepRound(
  ledger: LedgerStore,
  roundIdValue: string,
  baseline: CampaignKernelResult,
  hooks: SelfImprovingCampaignHooks,
  gateVersion: string = GATE_VERSION,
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
    gateVersion,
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
  gate: { readonly version: string; readonly evidence?: GateDecisionEvidence } = { version: GATE_VERSION },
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
    gateVersion: gate.version,
    driverVersion: observed?.driverVersion ?? hooks.driverVersion,
    driverFingerprint: observed?.driverFingerprint ?? hooks.driverFingerprint,
    seeds,
    decision: 'reject',
    reasonCodes: [...reasonCodes],
    ...(gate.evidence === undefined ? {} : { gateEvidence: gate.evidence }),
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
  // Opt-in fields are hashed only when set, so a gamma-3 policy keeps the digest its intents already pin.
  return createHash('sha256').update(JSON.stringify({
    version: gateVersionFor(config), rho: config.rho, r2AuditCoverage: config.r2AuditCoverage, C1: config.ablation?.C1 === true, C4: config.ablation?.C4 === true,
    skipR2Only: config.ablation?.skipR2Only === true, skipR3Only: config.ablation?.skipR3Only === true,
    ...(config.kappa === undefined ? {} : { kappa: config.kappa }),
    ...(config.alpha === undefined ? {} : { alpha: config.alpha }),
  })).digest('hex')
}

/**
 * Gamma-4 anchors R3 to the campaign's first baseline cost. That cost is already durable as the `cost` of the
 * campaign's first `evaluate` row (the settled metered cost), so a restarted process reads it back from the journal
 * instead of storing it twice; each gamma-4 decision also records it as `evidence.costAnchor`.
 */
function recordedCostAnchor(steps: readonly JournalStepRecord[]): GateCost | undefined {
  const row = steps.find(step => step.step === 'evaluate')
  if (row === undefined) return undefined
  const cost = row.payload.cost as Record<string, unknown> | null | undefined
  if (typeof cost !== 'object' || cost === null || cost.unit !== 'tokens' || typeof cost.total !== 'number'
    || !Number.isSafeInteger(cost.total) || cost.total < 0 || typeof cost.complete !== 'boolean') {
    throw new Error('campaign-resume: recorded baseline cost is untrusted')
  }
  return Object.freeze({ unit: 'tokens', total: cost.total, complete: cost.complete })
}

/** Gamma-4 journal fields of one decision; gamma-3 rows keep their original payload. */
function gamma4GatePayload(result: GateEvaluationResult): Record<string, unknown> {
  return {
    gateVersion: GATE_VERSION_GAMMA_4,
    ...(result.acceptBasis === undefined ? {} : { acceptBasis: result.acceptBasis }),
    ...(result.evidence === undefined ? {} : { evidence: result.evidence }),
  }
}

/** Finish a prepared promotion before another baseline or proposer call can run. */
async function recoverPromotion(
  deps: SelfImprovingCampaignDeps,
  steps: readonly JournalStepRecord[],
  canCommit: boolean,
): Promise<SelfImprovingRoundSummary | null> {
  const intent = steps.filter(row => row.step === 'promotion_intent').at(-1)
  if (!intent || steps.some(row => row.roundNumber === intent.roundNumber && row.step === 'round_complete')) return null
  const summary = recoveredSummary(intent.payload.summary)
  const prepared = parsePreparedPromotion(intent.payload.promotion)
  if (summary.roundNumber !== intent.roundNumber || summary.roundId !== roundId(deps.campaignId, intent.roundNumber)
    || prepared.entry.roundId !== summary.roundId || prepared.entry.candidateId !== intent.payload.candidateId
    || prepared.entry.diffDigest !== intent.payload.diffDigest || prepared.verification.artifactDigest !== intent.payload.profileDigest
    // Strict for the version that wrote the intent: recovery under another configured version would change its meaning.
    || intent.payload.gateVersion !== gateVersionFor(deps.gateConfig) || prepared.entry.gateVersion !== intent.payload.gateVersion) {
    throw new Error('promotion-recovery: no matching committed promotion')
  }
  if (intent.payload.policyDigest !== gatePolicyDigest(deps.gateConfig) || prepared.verification.suiteDigest !== deps.hooks.suiteDigest
    || prepared.entry.driverVersion !== deps.hooks.driverVersion || prepared.entry.driverFingerprint !== deps.hooks.driverFingerprint) {
    throw new Error('promotion-recovery: configured policy, suite or driver changed')
  }
  const promotionKey = deps.journal.promotionKey(deps.campaignId, summary.roundNumber, 'promote', prepared.entry.diffDigest)
  if (intent.payload.promotionKey !== promotionKey) throw new Error('promotion-intent-untrusted')
  const tip = observeLedgerTip(deps.ledger).digest
  if (tip === prepared.expectedTip) {
    let baselineCost = false, selectedCost = false
    for (const row of steps) {
      if (row.sequence >= intent.sequence) break
      if (row.roundNumber !== intent.roundNumber || row.step !== 'cost_observation' || row.payload.complete !== true) continue
      if (row.payload.stage === 'baseline') baselineCost = true
      if (row.payload.stage === (summary.decision === 'merged' ? 'merge' : 'candidate')) selectedCost = true
    }
    if (!canCommit || !baselineCost || !selectedCost) throw new Error('promotion-recovery: token accounting is incomplete')
    await commitPreparedPromotion(deps.markCredential, deps.ledger, deps.pointer, prepared, deps.profileStore)
  }
  const promotion = latestVerifiedPromotion(deps.ledger)
  if (!promotion || promotion.entry.roundId !== prepared.entry.roundId || promotion.entry.candidateId !== prepared.entry.candidateId
    || promotion.entry.diffDigest !== prepared.entry.diffDigest || promotion.profileDigest !== prepared.verification.artifactDigest
    || promotion.suiteDigest !== prepared.verification.suiteDigest) throw new Error('promotion-recovery: ledger changed after preparation')
  await reconcilePointerWithLedger(deps.ledger, deps.pointer, deps.profileStore, {
    profileDigest: promotion.profileDigest, markDigest: promotion.markDigest,
  })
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
  if (deps.hooks.evaluatedProfileIsArchived && deps.hooks.materializeProfileRevision !== undefined) {
    throw new Error('promotion-profile-mismatch: conflicting promotion profile sources')
  }
  assertProposerSampling(deps.config.proposerSeed, deps.config.proposerTemperature)
  const auditedBaselineRequired = deps.gateConfig.r2AuditCoverage === 'required'
    && gateRulesFor(deps.gateConfig.ablation).some(rule => rule.id === 'R2')
  const proposerSampling = {
    seed: deps.config.proposerSeed ?? null, temperature: deps.config.proposerTemperature ?? 0,
    schedule: 'alaira-proposer-seed-v1',
  }
  // One trusted snapshot per startup; each append still verifies the journal writer tip.
  const priorSteps = deps.journal.readSteps().filter(row => row.campaignId === deps.campaignId)
  const lastStep = priorSteps.at(-1)
  const gateVersion = gateVersionFor(deps.gateConfig)
  const gamma4 = gateVersion === GATE_VERSION_GAMMA_4
  // Without a trusted pairing source an alpha would silently make every gain unacceptable; refuse it instead.
  if (deps.gateConfig.alpha !== undefined && deps.hooks.pairedOutcomes === undefined) {
    throw new Error('gate-config: alpha needs a trusted paired-outcome source. An embedding host enables it by supplying '
      + 'hooks.pairedOutcomes from its own per-task evidence; `alaira run` supplies none, so leave alpha unset there')
  }
  const gatePin = gamma4 ? { version: gateVersion, policyDigest: gatePolicyDigest(deps.gateConfig) } : undefined
  let costAnchor = gamma4 ? recordedCostAnchor(priorSteps) : undefined
  // Profile sizes come only from the trusted host's archives; the proposer never reports them.
  const profileBytesOf = async (digest: string | undefined): Promise<number | undefined> => {
    if (!gamma4 || deps.gateConfig.kappa === undefined || deps.hooks.profileBytes === undefined || digest === undefined) return undefined
    const bytes = await deps.hooks.profileBytes(digest)
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error('profile-bytes: host reported an invalid size')
    return bytes
  }
  for (const row of priorSteps.filter(row => row.step === 'round_start')) {
    const previous = row.payload.proposerSampling ?? { seed: null, temperature: 0, schedule: 'alaira-proposer-seed-v1' }
    if (JSON.stringify(previous) !== JSON.stringify(proposerSampling)) {
      throw new Error('campaign-proposer-sampling-changed: use a new campaign id for different sampling')
    }
    // A gamma-3 round_start has no `gate` field, so its bytes stay as they were; any recorded round pins the version.
    if (JSON.stringify(row.payload.gate ?? null) !== JSON.stringify(gatePin ?? null)) {
      throw new Error('campaign-gate-policy-changed: use a new campaign id for a different gate version or policy')
    }
  }

  const rollback = await reconcileRollbackWithLedger(deps.ledger, deps.pointer, deps.profileStore)
  const rollbackPrefix = `${deps.campaignId}-r`
  if (rollback?.rollbackRecord.roundId.startsWith(rollbackPrefix)) {
    const roundNumber = Number(rollback.rollbackRecord.roundId.slice(rollbackPrefix.length))
    if (!Number.isSafeInteger(roundNumber) || roundNumber < 1) throw new Error('gate-rollback: invalid campaign round')
    if (lastStep?.step !== 'campaign_stop' || lastStep.payload.reason !== 'rolled_back') {
      deps.journal.appendStep(deps.campaignId, roundNumber, 'campaign_stop', {
        reason: 'rolled_back', profileDigest: rollback.pointer.profileDigest,
      })
    }
    return { campaignId: deps.campaignId, roundsCompleted: 0, stopReason: 'rolled_back', summaries: [] }
  }

  const terminal = priorSteps.findLast(row => row.step === 'campaign_stop' && row.payload.reason !== 'max_rounds')
    ?? (lastStep?.step === 'campaign_stop' && deps.config.maxRounds <= lastStep.roundNumber ? lastStep : undefined)
  if (terminal) {
    const reason = terminal.payload.reason
    if (reason !== 'max_rounds' && reason !== 'tau_par' && reason !== 'baseline_incomplete' && reason !== 'baseline_saturated'
      && reason !== 'cost_budget' && reason !== 'cost_unavailable' && reason !== 'rolled_back' && reason !== 'evaluation_only') {
      throw new Error('campaign-stop-untrusted: unknown terminal reason')
    }
    return { campaignId: deps.campaignId, roundsCompleted: 0, stopReason: reason, summaries: [] }
  }

  let replay = replayCampaignCost(priorSteps)
  const summaries: SelfImprovingRoundSummary[] = []
  const recovered = await recoverPromotion(deps, priorSteps, replay.settled && !replay.interrupted)
  if (recovered) summaries.push(recovered)
  if (replay.open !== undefined && !replay.interrupted && recovered === null) {
    // A killed process left this operation open: its spend is unknown, so record a lower bound and do not reuse it.
    // Not after a prepared promotion: there an open operation keeps blocking the commit, as recoverPromotion requires.
    const open = replay.open
    const receipt = deps.journal.appendStep(deps.campaignId, open.roundNumber, 'cost_observation', {
      unit: 'tokens', total: 0, modelCalls: 0, complete: false, stage: open.payload.stage, spentCost: replay.spentCost,
      operation: open.sequence, abandoned: true,
    })
    replay = replayCampaignCost([...priorSteps, receipt])
  }
  let parEmpty = 0
  if (!recovered) {
    for (let index = priorSteps.length - 1; index >= 0; index--) {
      const step = priorSteps[index]!
      if (step.step !== 'round_complete') continue
      if (step.payload.decision !== 'kept') break
      parEmpty++
    }
  }
  let roundsCompleted = recovered ? 1 : 0
  // Settled, not costComplete, decides whether to continue: without a budget a lower bound after an abandoned operation is enough.
  let { spentCost, settled: costSettled } = replay
  if (replay.interrupted) {
    return { campaignId: deps.campaignId, roundsCompleted, stopReason: 'evaluation_interrupted', summaries }
  }
  const beginCost = (roundNumber: number, stage: CampaignCostStage, metadata: Record<string, unknown> = {}): number =>
    deps.journal.appendStep(deps.campaignId, roundNumber, 'cost_start', { ...metadata, unit: 'tokens', stage }).sequence
  const installCost = (raw: ModelTokenCost) => {
    const settled = settleCampaignCost(spentCost, raw)
    spentCost = settled.spentCost
    costSettled = costSettled && settled.cost.complete
    return settled
  }
  const costPayload = (
    settled: ReturnType<typeof installCost>, stage: CampaignCostStage, operation: number,
  ) => ({
    ...settled.cost, stage, spentCost: settled.spentCost, operation,
    ...(settled.uncombinedTotal === undefined ? {} : { uncombinedTotal: settled.uncombinedTotal }),
  })
  const accountCost = (
    roundNumber: number, stage: CampaignCostStage, raw: ModelTokenCost, operation: number,
  ): { cost: ModelTokenCost; stop: SelfImprovingStopReason | undefined } => {
    const settled = installCost(raw)
    deps.journal.appendStep(deps.campaignId, roundNumber, 'cost_observation', costPayload(settled, stage, operation))
    const stop = !costSettled ? 'cost_unavailable'
      : deps.config.costBudget !== undefined && spentCost >= deps.config.costBudget ? 'cost_budget' : undefined
    return { cost: settled.cost, stop }
  }
  const accountInterruptedEvaluation = (
    roundNumber: number, stage: CampaignCostStage, raw: ModelTokenCost, operation: number, error: unknown,
  ): void => {
    const settled = installCost(raw)
    const campaignError = error instanceof CampaignEvaluationError ? error : undefined
    deps.journal.appendStep(deps.campaignId, roundNumber, 'evaluation_interrupted', {
      ...costPayload(settled,stage,operation),
      failureCode: campaignError?.code ?? 'EVALUATION_FAILED',
      ...(campaignError?.evaluationId === undefined ? {} : { evaluationId: campaignError.evaluationId }),
      ...(campaignError?.interruption === undefined ? {} : { interruption: campaignError.interruption }),
    })
  }
  const stopForCost = (roundNumber: number, reason: SelfImprovingStopReason): SelfImprovingRunResult => {
    deps.journal.appendStep(deps.campaignId, roundNumber, 'campaign_stop', { reason, unit: 'tokens', spentCost })
    return { campaignId: deps.campaignId, roundsCompleted, stopReason: reason, summaries }
  }
  const evaluateWithCost = async (roundNumber: number, stage: Exclude<CampaignCostStage, 'proposer'>, body: () => Promise<CampaignKernelResult>) => {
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
    const { cost, stop } = accountCost(roundNumber, stage, result.cost, operation)
    return { result: { ...result, cost }, stop }
  }
  let startRound = 1
  if (recovered !== null) {
    startRound = recovered.roundNumber + 1
  } else if (lastStep !== undefined) {
    const completed = lastStep.step === 'round_complete' || lastStep.step === 'campaign_stop' || lastStep.step === 'promote'
    startRound = lastStep.roundNumber + (completed ? 1 : 0)
  }

  if (!costSettled) return stopForCost(startRound, 'cost_unavailable')
  // An abandoned operation leaves only a lower bound, which cannot enforce a budget.
  if (deps.config.costBudget !== undefined && replay.abandoned > 0) return stopForCost(startRound, 'cost_unavailable')
  if (deps.config.costBudget !== undefined && spentCost >= deps.config.costBudget) return stopForCost(startRound, 'cost_budget')
  const resume = deps.roundState !== undefined && recovered === null && lastStep !== undefined && startRound === lastStep.roundNumber
    ? restoreOpenRound(priorSteps, startRound, roundId(deps.campaignId, startRound), deps.roundState) : undefined
  if (parEmpty > 0 && parEmpty >= deps.config.tauPar) {
    const lastComplete = priorSteps.findLast(row => row.step === 'round_complete')
    if (!lastComplete) throw new Error('campaign-stop-untrusted: missing completed round for patience stop')
    deps.journal.appendStep(deps.campaignId, lastComplete.roundNumber, 'campaign_stop', { reason: 'tau_par' })
    return { campaignId: deps.campaignId, roundsCompleted, stopReason: 'tau_par', summaries }
  }
  for (let roundNumber = startRound; roundNumber <= deps.config.maxRounds; roundNumber++) {
    if (deps.config.costBudget !== undefined && spentCost >= deps.config.costBudget) return stopForCost(roundNumber, 'cost_budget')
    const rid = roundId(deps.campaignId, roundNumber)
    const baselinePointer = deps.pointer.readCurrent()
    if (!baselinePointer) throw new Error('promotion-base-changed: no active profile for baseline')
    // Continue the round a killed process left open; any other round starts from scratch.
    const restored = roundNumber === startRound ? resume : undefined
    if (restored === undefined) {
      deps.journal.appendStep(deps.campaignId, roundNumber, 'round_start', {
        roundId: rid, proposerSampling, ...(gatePin === undefined ? {} : { gate: gatePin }),
      })
    }

    let baseline: CampaignKernelResult
    if (restored?.baseline !== undefined) {
      baseline = restored.baseline
      deps.hooks.adoptRecordedBaseline?.(baseline)
    } else {
      const evaluated = await evaluateWithCost(roundNumber, 'baseline', deps.hooks.evaluateBaseline)
      baseline = evaluated.result
      const stateDigest = deps.roundState?.write(`${rid}-baseline`, baseline)
      deps.journal.appendStep(deps.campaignId, roundNumber, 'evaluate', {
        comparison: baseline.comparison, cost: baseline.cost,
        ...(baseline.evaluationId === undefined ? {} : { evaluationId: baseline.evaluationId }),
        metrics: { heldIn: baseline.heldIn.metrics, heldOut: baseline.heldOut.metrics },
        seeds: baseline.seeds, executions: baseline.executions,
        ...(baseline.policyAuditComplete === undefined ? {} : { policyAuditComplete: baseline.policyAuditComplete }),
        ...(baseline.observations === undefined ? {} : { observations: baseline.observations }),
        ...(baseline.profileDigest === undefined ? {} : { profileDigest: baseline.profileDigest }),
        ...(stateDigest === undefined ? {} : { stateDigest }),
      })
      if (evaluated.stop !== undefined) return stopForCost(roundNumber, evaluated.stop)
    }
    if (baseline.profileDigest !== undefined && baseline.profileDigest !== baselinePointer.profileDigest) {
      throw new Error('promotion-base-changed: evaluator reported a different baseline profile')
    }
    const baselineAuditMissing = auditedBaselineRequired && baseline.policyAuditComplete !== true
    if (!areRequiredExecutionsComplete(baseline.executions) || baselineAuditMissing) {
      deps.journal.appendStep(deps.campaignId, roundNumber, 'campaign_stop', {
        reason: 'baseline_incomplete', executions: baseline.executions,
        detail: baselineAuditMissing && baseline.observations?.auditCovered !== true ? 'audit-observation-missing' : 'outcome-error',
        ...(baseline.observations === undefined ? {} : { observations: baseline.observations }),
        seeds: baseline.seeds,
        ...(baseline.profileDigest === undefined ? {} : { profileDigest: baseline.profileDigest }),
      })
      return { campaignId: deps.campaignId, roundsCompleted, stopReason: 'baseline_incomplete', summaries }
    }
    // After the completeness check, so only a complete measurement ends as evaluation_only; a saturated one still counts.
    if (deps.config.evaluationOnly === true) {
      deps.journal.appendStep(deps.campaignId, roundNumber, 'campaign_stop', { reason: 'evaluation_only' })
      return { campaignId: deps.campaignId, roundsCompleted, stopReason: 'evaluation_only', summaries }
    }
    const baselineBytes = await profileBytesOf(baselinePointer.profileDigest)
    // At the ceiling on both partitions no candidate can rise, so R1 can only accept one that is simpler or cheaper
    // (gamma-4 with kappa). Keep proposing only while the baseline leaves that possible: a complete positive cost to
    // undercut or a stored size to shrink. maxRounds, tauPar and any cost budget still bound the rounds.
    const efficiencyGainPossible = deps.gateConfig.kappa !== undefined && (baselineBytes !== undefined && baselineBytes > 0
      || baseline.cost.complete === true && Number.isSafeInteger(baseline.cost.total) && baseline.cost.total > 0)
    if (!efficiencyGainPossible && auditedBaselineRequired
      && baseline.heldIn.metrics.meanP === 1 && baseline.heldOut.metrics.meanP === 1) {
      deps.journal.appendStep(deps.campaignId, roundNumber, 'campaign_stop', { reason: 'baseline_saturated' })
      return { campaignId: deps.campaignId, roundsCompleted, stopReason: 'baseline_saturated', summaries }
    }
    const proposerView = {
      heldIn: { metrics: baseline.heldIn.metrics, failureTraces: baseline.heldIn.failureTraces ?? [] },
    }
    const evidence = mineFailures(proposerView)
    // Content-free evidence summary for lineage (docs/proyecto/04 §7.1): held-in signatures and task ids only.
    if (restored?.evidenceJournaled !== true) {
      deps.journal.appendStep(deps.campaignId, roundNumber, 'evidence', {
        groups: evidence.groups.length,
        signatures: evidence.groups.map(group => ({
          signatureKey: group.signatureKey, surface: group.surface, taskIds: [...group.taskIds], occurrences: group.occurrences,
        })),
      })
    }

    const proposer = deps.createProposer(rid, baseline, roundNumber)
    let proposerCostTotal = 0, proposerModelCalls = 0
    const accountProposer = (operation: number): SelfImprovingStopReason | undefined => {
      const cost = proposer.cost
      const { stop } = accountCost(roundNumber, 'proposer', proposerSpendDelta(cost, proposerCostTotal, proposerModelCalls), operation)
      proposerCostTotal = cost.total
      proposerModelCalls = cost.modelCalls
      return stop
    }
    const accepted: AcceptedCandidateRecord[] = []
    let rejected = 0
    if (gamma4 && costAnchor === undefined) costAnchor = Object.freeze({ unit: 'tokens', total: baseline.cost.total, complete: baseline.cost.complete })
    const gateBaseline: GateBaselineInput = !gamma4 ? toGateBaseline(baseline) : Object.freeze({
      ...toGateBaseline(baseline),
      ...(costAnchor === undefined ? {} : { costAnchor }),
      ...(baselineBytes === undefined ? {} : { profileBytes: baselineBytes }),
    })
    /** Gate an evaluated candidate or merge against this round's baseline, adding the gamma-4 host inputs. */
    const decide = async (result: CampaignKernelResult): Promise<GateEvaluationResult> => {
      const candidate: GateCandidateInput = toGateCandidate(baseline, result, true, true)
      if (!gamma4) return evaluateGate(gateBaseline, candidate, deps.gateConfig)
      const bytes = await profileBytesOf(result.profileDigest)
      const pairs = deps.gateConfig.alpha === undefined ? undefined : await deps.hooks.pairedOutcomes?.(baseline, result)
      return evaluateGate(gateBaseline, Object.freeze({
        ...candidate,
        ...(bytes === undefined ? {} : { profileBytes: bytes }),
        ...(pairs === undefined ? {} : { pairedOutcomes: pairs }),
      }), deps.gateConfig)
    }
    const journalCandidateEvaluation = (
      round: number, round_id: string, index: number, candidateId: string, candidateEval: CampaignKernelResult,
    ): void => {
      const stateDigest = deps.roundState?.write(`${round_id}-c${index}-evaluation`, candidateEval)
      deps.journal.appendStep(deps.campaignId, round, 'candidate_evaluate', {
        cost: candidateEval.cost,
        ...(candidateEval.evaluationId === undefined ? {} : { evaluationId: candidateEval.evaluationId }),
        metrics: { heldIn: candidateEval.heldIn.metrics, heldOut: candidateEval.heldOut.metrics },
        ...(candidateEval.policyAuditComplete === undefined ? {} : { policyAuditComplete: candidateEval.policyAuditComplete }),
        ...(candidateEval.observations === undefined ? {} : { observations: candidateEval.observations }),
        comparison: candidateEval.comparison,
        candidateId,
        executions: candidateEval.executions,
        ...(candidateEval.profileDigest === undefined ? {} : { profileDigest: candidateEval.profileDigest }),
        ...(stateDigest === undefined ? {} : { stateDigest }),
      })
    }
    /** Gate an admitted, evaluated candidate; returns its record when accepted, after journaling and ledgering a rejection. */
    const gateCandidate = async (
      round: number, round_id: string, index: number, candidateId: string,
      patches: readonly MergePatch[], candidateEval: CampaignKernelResult,
    ): Promise<AcceptedCandidateRecord | undefined> => {
      const gateResult = await decide(candidateEval)
      deps.journal.appendStep(deps.campaignId, round, 'candidate_gate', {
        candidateId, decision: gateResult.decision, reasonCodes: [...gateResult.reasonCodes], deltas: { ...gateResult.deltas },
        ...(gamma4 ? gamma4GatePayload(gateResult) : {}),
      })
      if (gateResult.decision === 'accept') {
        return { candidateId, candidateIndex: index, patches, gateResult, roundMetrics: roundMetricsOf(candidateEval) }
      }
      adversarialLedgerReject(deps.ledger, round_id, candidateId, digestPatches(patches), candidateEval.seeds, deps.hooks,
        gateResult.reasonCodes, candidateEval.totalViolations, candidateEval,
        { version: gateVersion, ...(gateResult.evidence === undefined ? {} : { evidence: gateResult.evidence }) })
      return undefined
    }

    if (restored?.proposeJournaled !== true) deps.journal.appendStep(deps.campaignId, roundNumber, 'propose', { k: deps.config.candidateCount })

    for (let j = 1; j <= deps.config.candidateCount; j++) {
      const candidateId = `${rid}-c${j}`
      const prior = restored?.candidates.get(j)
      if (prior?.gate !== undefined) {
        // Decided before the restart: its ledger row and journal rows already exist.
        if (prior.gate.decision !== 'accept') { rejected++; continue }
        if (prior.patches === undefined || prior.evaluation === undefined) throw new Error('campaign-resume: accepted candidate state missing')
        const gateResult = await decide(prior.evaluation)
        // Gamma-4 replays its basis and cost/size inputs too, so a changed archive, anchor or outcome cannot slip through.
        if (gateResult.decision !== 'accept' || gamma4 && (gateResult.acceptBasis !== prior.gate.acceptBasis
          || JSON.stringify(gateResult.evidence) !== JSON.stringify(prior.gate.evidence))) {
          throw new Error('campaign-resume: restored candidate no longer passes its recorded gate')
        }
        accepted.push({ candidateId, candidateIndex: j, patches: prior.patches, gateResult, roundMetrics: roundMetricsOf(prior.evaluation) })
        continue
      }
      if (prior?.patches !== undefined) {
        // Proposed, admitted and preflighted before the restart: evaluate (or gate) it without proposing again.
        const patchBodies = prior.patches
        let candidateEval = prior.evaluation
        if (candidateEval === undefined) {
          const evaluated = await evaluateWithCost(roundNumber, 'candidate', () => deps.hooks.evaluatePatches(patchBodies))
          candidateEval = evaluated.result
          journalCandidateEvaluation(roundNumber, rid, j, candidateId, candidateEval)
          if (evaluated.stop !== undefined) return stopForCost(roundNumber, evaluated.stop)
        }
        const decided = await gateCandidate(roundNumber, rid, j, candidateId, patchBodies, candidateEval)
        if (decided === undefined) rejected++
        else accepted.push(decided)
        maybeCrash(deps, 'candidate_gate')
        continue
      }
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
        // Abstaining is an outcome, not a fault: its row records the empty change set and no violation.
        const abstained = error instanceof ProposerAdapterError && error.code === 'ABSTAINED'
        adversarialLedgerReject(deps.ledger, rid, candidateId, abstained ? digestPatches([]) : 'f'.repeat(64), baseline.seeds, deps.hooks,
          reasonCodes, abstained ? 0 : 1, undefined, { version: gateVersion })
        deps.journal.appendStep(deps.campaignId, roundNumber, 'candidate_gate', {
          candidateId,
          decision: 'reject',
          reason,
          reasonCodes: [...reasonCodes],
        })
        if (proposerCostStop !== undefined) return stopForCost(roundNumber, proposerCostStop)
        continue
      }

      const cleanup = proposerResult.cleanup?.bind(proposerResult)
      let patchBodies: readonly MergePatch[] | undefined
      let admitted = false
      try {
        admitted = proposerResult.admission.decision === 'allow'
        const proposerCostStop = accountProposer(proposerOperation)
        if (proposerCostStop !== undefined) return stopForCost(roundNumber, proposerCostStop)
        patchBodies = freezeMergePatches(deps.hooks.resolveCandidatePatches(proposerResult, j))
        const audit = { ...proposerResult.audit, regressionRisks: [...proposerResult.audit.regressionRisks] }
        if (admitted && patchBodies.length > 0) {
          await deps.adapters.toolPreflight(proposerResult.worktreePath, patchBodies)
          const stateDigest = deps.roundState?.write(`${rid}-c${j}-patches`, patchBodies)
          deps.journal.appendStep(deps.campaignId, roundNumber, 'candidate_preflight', {
            candidateId, ok: true, diffDigest: digestPatches(patchBodies), audit, ...(stateDigest === undefined ? {} : { stateDigest }),
          })
        }
      }
      catch (error) {
        // A host failure before resolving the patch is not an evaluated candidate.
        if (patchBodies === undefined) throw error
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
          gateBaseline, toGateCandidate(baseline, baseline, admitted, toolGreen), deps.gateConfig,
        )
        const reasonCodes = deniedTools.length > 0
          ? [...new Set([...gateResult.reasonCodes, 'I3'])]
          : gateResult.reasonCodes
        adversarialLedgerReject(
          deps.ledger, rid, candidateId, digestPatches(patchBodies), baseline.seeds,
          deps.hooks, reasonCodes, violations, undefined, { version: gateVersion },
        )
        deps.journal.appendStep(deps.campaignId, roundNumber, 'candidate_gate', {
          candidateId, decision: 'reject', reasonCodes,
        })
        continue
      }
      finally {
        await cleanup?.()
      }

      if (!admitted || patchBodies.length === 0) {
        rejected++
        const reason = admitted ? 'empty-patch' : 'admission'
        const reasonCodes = ['R4']
        deps.journal.appendStep(deps.campaignId, roundNumber, 'candidate_preflight', { candidateId, ok: false, reason })
        adversarialLedgerReject(deps.ledger, rid, candidateId, digestPatches(patchBodies), baseline.seeds, deps.hooks, reasonCodes, 0,
          undefined, { version: gateVersion })
        deps.journal.appendStep(deps.campaignId, roundNumber, 'candidate_gate', { candidateId, decision: 'reject', reasonCodes })
        continue
      }

      const evaluatedPatches = patchBodies
      const { result: candidateEval, stop: candidateCostStop } = await evaluateWithCost(roundNumber, 'candidate', () => deps.hooks.evaluatePatches(evaluatedPatches))
      journalCandidateEvaluation(roundNumber, rid, j, candidateId, candidateEval)
      if (candidateCostStop !== undefined) return stopForCost(roundNumber, candidateCostStop)

      const decided = await gateCandidate(roundNumber, rid, j, candidateId, evaluatedPatches, candidateEval)
      if (decided === undefined) rejected++
      else accepted.push({ ...decided, proposer: proposerResult })

      maybeCrash(deps, 'candidate_gate')
    }

    const firstAccepted = accepted[0]
    if (!firstAccepted) {
      recordKeepRound(deps.ledger, rid, baseline, deps.hooks, gateVersion)
      deps.journal.appendStep(deps.campaignId, roundNumber, 'keep_profile', { roundId: rid })
      summaries.push({ roundId: rid, roundNumber, decision: 'kept', acceptedCount: 0, rejectedCount: rejected })
      parEmpty++
      deps.journal.appendStep(deps.campaignId, roundNumber, 'round_complete', { decision: 'kept' })
      roundsCompleted++
      maybeCrash(deps, 'round_complete')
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
      await promoteOnce(deps, rid, roundNumber, baselinePointer, firstAccepted, summary)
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
    const mergedPatches = canonicalMergedPatches(contributions)
    const mergeBuild = await mergeFn(deps.manifest, deps.gitRoot, rid, contributions, mergedPatches)
    let mergeAdmitted = false, mergeToolsGreen = false
    try {
      mergeAdmitted = mergeBuild.admission.decision === 'allow'
      if (mergeAdmitted) {
        await deps.adapters.toolPreflight(mergeBuild.worktreePath, mergedPatches)
        mergeToolsGreen = true
      }
    }
    catch {
      mergeToolsGreen = false
    }
    finally {
      await mergeBuild.cleanup?.()
    }

    let mergeEval: CampaignKernelResult | undefined
    let mergeGate: GateEvaluationResult | undefined
    if (mergeToolsGreen) {
      const { result, stop } = await evaluateWithCost(roundNumber, 'merge', () => deps.hooks.evaluatePatches(mergedPatches))
      mergeEval = result
      deps.journal.appendStep(deps.campaignId, roundNumber, 'merge_evaluate', {
        cost: result.cost, comparison: result.comparison, executions: result.executions,
        ...(result.observations === undefined ? {} : { observations: result.observations }),
        ...(result.evaluationId === undefined ? {} : { evaluationId: result.evaluationId }),
        metrics: { heldIn: result.heldIn.metrics, heldOut: result.heldOut.metrics },
        ...(result.profileDigest === undefined ? {} : { profileDigest: result.profileDigest }),
      })
      if (stop !== undefined) return stopForCost(roundNumber, stop)
      mergeGate = await decide(result)
      deps.journal.appendStep(deps.campaignId, roundNumber, 'merge_revalidate', {
        comparison: result.comparison,
        decision: mergeGate.decision,
        executions: result.executions,
        ...(result.profileDigest === undefined ? {} : { profileDigest: result.profileDigest }),
        ...(gamma4 ? gamma4GatePayload(mergeGate) : {}),
      })
    } else {
      deps.journal.appendStep(deps.campaignId, roundNumber, 'merge_revalidate', {
        decision: 'reject',
        reason: mergeAdmitted ? 'tool-preflight' : 'admission',
      })
    }

    if (mergeGate?.decision === 'accept' && mergeEval !== undefined) {
      const summary: SelfImprovingRoundSummary = {
        roundId: rid, roundNumber, decision: 'merged', acceptedCount: accepted.length, rejectedCount: rejected,
      }
      await promoteOnce(deps, rid, roundNumber, baselinePointer, {
        ...firstAccepted,
        candidateId: `${rid}-merge`,
        patches: mergedPatches,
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
      // Gamma-4 breaks pass-rate ties by the cost and size its gate recorded; gamma-3 keeps the first such candidate.
      const best = selectBestSingleCandidate(accepted.map(row => {
        const evidence = row.gateResult.evidence
        return {
          candidateId: row.candidateId,
          heldInP: row.roundMetrics.partitionMetrics.heldIn.meanP,
          heldOutP: row.roundMetrics.partitionMetrics.heldOut.meanP,
          record: row,
          ...(evidence?.candidateCost.complete === true ? { cost: evidence.candidateCost.total } : {}),
          ...(evidence?.candidateProfileBytes === undefined ? {} : { profileBytes: evidence.candidateProfileBytes }),
        }
      }), { breakTiesByEfficiency: gamma4 }).record
      const summary: SelfImprovingRoundSummary = {
        roundId: rid, roundNumber, decision: 'promoted', acceptedCount: 1, rejectedCount: rejected,
      }
      await promoteOnce(deps, rid, roundNumber, baselinePointer, best, summary)
      summaries.push(summary)
      parEmpty = 0
    }
    roundsCompleted++
    deps.journal.appendStep(deps.campaignId, roundNumber, 'round_complete', {
      decision: mergeGate?.decision === 'accept' ? 'merged' : 'promoted',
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
  baselinePointer: ActivePointerRecord,
  accepted: AcceptedCandidateRecord,
  summary: SelfImprovingRoundSummary,
): Promise<void> {
  const diffDigest = digestPatches(accepted.patches)
  const promotionKey = deps.journal.promotionKey(deps.campaignId, roundNumber, 'promote', diffDigest)
  if (deps.journal.hasPromotion(promotionKey)) {
    deps.journal.appendStep(deps.campaignId, roundNumber, 'promote', { promotionKey, skipped: true })
    return
  }
  const observedDigest = accepted.roundMetrics.profileDigest
  const targetProfileDigest = deps.hooks.evaluatedProfileIsArchived
    ? observedDigest
    : deps.hooks.materializeProfileRevision
      ? await deps.hooks.materializeProfileRevision(accepted.patches)
      : deps.hooks.profileDigest
  if (targetProfileDigest === undefined) throw new Error('promotion-profile-mismatch: evaluated archive identity missing')
  if (accepted.roundMetrics.profileDigest !== undefined && accepted.roundMetrics.profileDigest !== targetProfileDigest) {
    throw new Error('promotion-profile-mismatch: materialized revision differs from evaluated revision')
  }
  const partitionMetrics = ledgerPartitionMetrics(accepted.roundMetrics)
  const prepared = await prepareCampaignPromotion(deps.ledger, deps.pointer, baselinePointer, {
    roundId: roundIdValue, candidateId: accepted.candidateId, diffDigest, auditRecord: deps.hooks.auditRecord,
    partitionMetrics, driverVersion: accepted.roundMetrics.driverVersion, driverFingerprint: accepted.roundMetrics.driverFingerprint,
    seeds: accepted.roundMetrics.seeds, profileDigest: targetProfileDigest, suiteDigest: deps.hooks.suiteDigest,
    gateResult: accepted.gateResult, gateVersion: gateVersionFor(deps.gateConfig),
  }, deps.profileStore)
  deps.journal.appendStep(deps.campaignId, roundNumber, 'promotion_intent', {
    promotionKey, profileDigest: targetProfileDigest, diffDigest, candidateId: accepted.candidateId,
    gateVersion: gateVersionFor(deps.gateConfig), policyDigest: gatePolicyDigest(deps.gateConfig), summary, promotion: prepared,
  })
  maybeCrash(deps, 'promotion_intent')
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
    /** The gate version in force; defaults to gamma-3, so existing probes write the rows they wrote before. */
    gateVersion?: GateVersion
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
    undefined,
    { version: input.gateVersion ?? GATE_VERSION },
  )
}

/** Resume a campaign after {@link SelfImprovingCampaignHooks.simulateCrashAfterJournalStep} interrupted a round. */
export async function resumeAfterCrashWith(deps: BoundCampaignDeps): Promise<SelfImprovingRunResult> {
  const { simulateCrashAfterJournalStep: _ignored, ...hooks } = deps.hooks
  return runSelfImprovingCampaignWith({ ...deps, hooks })
}
