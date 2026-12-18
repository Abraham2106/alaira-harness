/** Campaign metrics with driver pinning, visibility projections and ledger-ready aggregates. */
import { createHash } from 'node:crypto'
import { deepFreeze } from '../util.ts'
import { classifyClosureFailure, classifyInvalidJsonAnswer } from '../evals/classify.ts'
import type { EvidenceStore } from '../stores/evidence-store.ts'
import { isCampaignTaskConcurrency, isCostBearingError, type AuditReaderPort, type AuditRecordPort, type EvaluationAuthorityPort, type EvaluationRequestPort, type ModelDriverPort, type FinalAnswerSummary, type ModelTokenCost, type TaskEvaluationDiagnosticsContext, type TaskEvaluationResultPort, type TaskEvaluatorPort, type TaskPolicyAudit } from './ports.ts'
import { isCompleteModelTokenCost } from './model-token-cost.ts'
import { hashValue, isRecord, stableStringify } from './canonical.ts'
import { CampaignSuiteError, matchesCampaignModelIdentity, normalizeCampaignModelIdentity, type CampaignModelIdentity } from './model-identity.ts'

export { CampaignSuiteError, normalizeCampaignModelIdentity, type CampaignModelIdentity }
import { resolvePartitionTask, verifiedTaskPartitionSplit, type PartitionName, type TaskPartitionRef, type TaskPartitionSplit } from './partitions.ts'
import { PartitionSuiteError } from './partitions.ts'
import type { TaskCatalog } from './catalog.ts'
import type { CheckStatus, TaskStatus } from './types.ts'
import type { CampaignEvidenceKey } from './campaign-evidence.ts'

/** Numeric aggregates compatible with experiment-ledger `PartitionMetrics` (round metrics in, no prompts). */
export interface PartitionMetricAggregate {
  readonly meanP: number
  readonly cost: number
  readonly violations: number
}

export interface PartitionMetricsSnapshot {
  readonly heldIn: PartitionMetricAggregate
  readonly heldOut: PartitionMetricAggregate
}

export interface CampaignRoundMetrics {
  readonly cost: ModelTokenCost
  readonly comparison: CampaignComparisonIdentity
  /** Actual harness revision evaluated by the host; absent for standalone task aggregation. */
  readonly profileDigest?: string
  readonly partitionMetrics: PartitionMetricsSnapshot
  readonly driverVersion: string
  readonly driverFingerprint: string
  readonly seeds: Readonly<{ heldIn: string; heldOut: string; sealed: string }>
  readonly totalViolations: number
}

/** Structured held-in failure trace exposed to a proposer view. */
export interface HeldInFailureTrace {
  /** Bounded public instruction for this failed held-in task; never verifier source or fixtures. */
  readonly taskInstruction?: string
  readonly taskId: string
  readonly taskVersion: string
  readonly repetition: number
  readonly status: TaskStatus
  readonly reason?: 'invalid-answer'
  /** Distinct closure mode of an invalid answer, for example the turn ended on progress narration. */
  readonly closureFailure?: 'closed-with-progress-text'
  /** Bounded held-in answer shape; present only with an invalid answer reason. */
  readonly answer?: FinalAnswerSummary
  readonly detail: string | null
  readonly checks: readonly { readonly id: string; readonly status: CheckStatus; readonly detail: string | null }[]
}

export interface CampaignPartitionKernelView {
  readonly metrics: PartitionMetricAggregate
  readonly failureTraces?: readonly HeldInFailureTrace[]
}

/** Observed outcomes for the planned held-in and held-out executions; failures are valid completed tasks. */
export interface CampaignExecutionCounts {
  readonly required: number
  readonly completed: number
  readonly withinLimits: number
  readonly errorOrUnsupported: number
}

export interface CampaignOutcomeObservations {
  /** Tasks with an observed normal final response closure. */
  readonly executionComplete: number
  /** Answer categories before the selected protocol decides which outcomes count toward the gate. */
  readonly answerOutcome: Readonly<Record<'pass' | 'fail' | 'invalid' | 'error', number>>
  /** All planned tasks supplied complete, valid scoped policy receipts. */
  readonly auditCovered: boolean
}

export type CampaignOutcomeProtocol = 'v1' | 'v2'

/** Content-free progress when a held partition evaluation throws before producing its full result. */
export interface CampaignEvaluationInterruption {
  readonly partition: PartitionName
  readonly repetition: number
  readonly executions: CampaignExecutionCounts
  readonly comparison: CampaignComparisonIdentity
}

export interface CampaignKernelResult {
  /** Host-only reference to durable per-task observations; omitted for unrecorded standalone evaluations. */
  readonly evaluationId?: string
  /** Scoped audit and eligible outcomes for every planned task, as required by the gate. */
  readonly policyAuditComplete?: boolean
  readonly observations?: CampaignOutcomeObservations
  readonly cost: ModelTokenCost
  /** Actual evaluation plan, model route and evaluator identity; excludes mutable harness prompts. */
  readonly comparison: CampaignComparisonIdentity
  /** Counts derived from returned verifier outcomes, never from declared completion. */
  readonly executions: CampaignExecutionCounts
  /** Effective archived harness revision supplied by the campaign host; absent for standalone task aggregation. */
  readonly profileDigest?: string
  readonly driverVersion: string
  readonly driverFingerprint: string
  readonly seeds: Readonly<{ heldIn: string; heldOut: string; sealed: string }>
  readonly heldIn: CampaignPartitionKernelView
  readonly heldOut: CampaignPartitionKernelView
  readonly totalViolations: number
}

export interface CampaignComparisonIdentity {
  readonly planDigest: string
  readonly modelDigest: string
  /** Exact local artifact/manifest identity when the driver can attest it; otherwise provider/route-only. */
  readonly nativeModelIdentity: CampaignModelIdentity
  readonly evaluatorDigest: string
}

/** Resolve native model identity without loading weights, then validate the host readback. */
export async function resolveCampaignModelIdentity(
  driver: ModelDriverPort,
  provider: string,
  model: string,
  signal?: AbortSignal,
): Promise<CampaignModelIdentity> {
  return normalizeCampaignModelIdentity(await driver.resolveNativeModelIdentity?.(provider, model, signal))
}

/** Reject native weight, manifest, runtime or device drift inside one measured checkpoint. */
export async function assertCampaignModelIdentityPinned(
  pinned: CampaignModelIdentity,
  driver: ModelDriverPort,
  provider: string,
  model: string,
  signal?: AbortSignal,
): Promise<void> {
  const observed = await resolveCampaignModelIdentity(driver, provider, model, signal)
  if (!matchesCampaignModelIdentity(pinned, observed)) {
    throw new CampaignSuiteError('BACKEND_DRIFT', 'Native model identity changed during campaign evaluation')
  }
}

/** Compare observed identities, partition membership and driver metadata before applying R1. */
export function areCampaignsComparable(baseline: CampaignKernelResult, candidate: CampaignKernelResult): boolean {
  return Number.isSafeInteger(baseline.executions.required) && baseline.executions.required > 0
    && baseline.executions.required === candidate.executions.required
    && baseline.comparison.planDigest === candidate.comparison.planDigest
    && baseline.comparison.modelDigest === candidate.comparison.modelDigest
    && baseline.comparison.evaluatorDigest === candidate.comparison.evaluatorDigest
    && baseline.driverVersion === candidate.driverVersion
    && baseline.driverFingerprint === candidate.driverFingerprint
    && baseline.seeds.heldIn === candidate.seeds.heldIn
    && baseline.seeds.heldOut === candidate.seeds.heldOut
    && baseline.seeds.sealed === candidate.seeds.sealed
}

/** Proposer input: held-in Din traces and aggregates only. */
export interface ProposerCampaignView {
  readonly heldIn: {
    readonly metrics: PartitionMetricAggregate
    readonly failureTraces: readonly HeldInFailureTrace[]
  }
}

export interface CampaignEvaluatorOptions {
  readonly outcomeProtocol?: CampaignOutcomeProtocol
  /** Use the scoped per-task policy receipts from a trusted evaluator instead of the legacy audit reader. */
  readonly requireTaskPolicyAudit?: true
  /** Host opt-in for isolated per-task policy receipts with durable settlement; defaults to one. */
  readonly maxConcurrentTasks?: number
  /** Optional host experiment, off by default: commit the currently ready group of reservations. */
  readonly groupEvidenceReservations?: true
  readonly split: TaskPartitionSplit
  readonly repetitions: number
  /** Host-only durable observations; never include this store in a proposer projection. */
  readonly evidence?: { readonly store: EvidenceStore; readonly evaluationId: string; readonly profileDigest: string }
}

class CampaignPartitionInterruptionError extends Error {
  readonly failureCause: unknown
  constructor(cause: unknown, readonly interruption: CampaignEvaluationInterruption) {
    super(cause instanceof Error ? cause.message : 'Campaign partition evaluation failed', { cause })
    this.name = 'CampaignPartitionInterruptionError'
    this.failureCause = cause
  }
}

/** Retains all measured model work before a campaign evaluation failed. */
export class CampaignEvaluationError extends Error {
  readonly code: CampaignSuiteError['code'] | 'EVALUATION_FAILED'
  constructor(
    cause: unknown,
    readonly cost: ModelTokenCost,
    readonly interruption?: CampaignEvaluationInterruption,
    readonly evaluationId?: string,
  ) {
    super(cause instanceof Error ? cause.message : 'Campaign evaluation failed', { cause })
    this.name = 'CampaignEvaluationError'
    this.code = cause instanceof CampaignSuiteError ? cause.code : 'EVALUATION_FAILED'
  }
}

function countHardViolations(records: readonly AuditRecordPort[], sinceSequence: number): number {
  let violations = 0
  for (const record of records) {
    if (record.sequence <= sinceSequence) continue
    const { fact } = record
    if (fact.origin !== 'evaluation') continue
    if (fact.phase === 'decision' && fact.result === 'deny') violations++
    if (fact.result === 'unavailable' && (fact.action === 'evaluation-tool' || fact.action === 'evaluation-model')) violations++
  }
  return violations
}

function failureTrace(
  task: TaskPartitionRef,
  repetition: number,
  verification: TaskEvaluationResultPort['verification'],
  status: TaskStatus,
  reason: 'invalid-answer' | undefined,
  taskInstruction?: string,
  closureFailure?: 'closed-with-progress-text',
  answer?: FinalAnswerSummary,
): HeldInFailureTrace | null {
  if (status !== 'fail' && status !== 'error') return null
  return Object.freeze({
    taskId: task.id,
    taskVersion: task.version,
    repetition,
    status,
    ...(reason === undefined ? {} : { reason }),
    ...(reason === undefined || closureFailure === undefined ? {} : { closureFailure }),
    ...(reason === undefined || answer === undefined ? {} : { answer: Object.freeze({ ...answer }) }),
    detail: verification.detail,
    checks: Object.freeze(verification.checks.map(check => Object.freeze({
      id: check.id,
      status: check.status,
      detail: check.detail,
    }))),
    ...(taskInstruction === undefined ? {} : { taskInstruction: taskInstruction.slice(0, 512) }),
  })
}

function aggregatePartition(observed: number, passes: number, tokens: number, violations: number): PartitionMetricAggregate {
  return Object.freeze({ meanP: observed === 0 ? 0 : passes / observed, cost: observed === 0 ? 0 : tokens / observed, violations })
}

function driverMetadataValue(driver: ModelDriverPort) {
  const { apiVersion, id, kind, implementation, tools } = driver.metadata
  return { apiVersion, id, kind, implementation, tools }
}

/** Pinning digest over stable driver metadata; backend drift fails closed when it changes. */
export function driverFingerprint(driver: ModelDriverPort): string {
  return hashValue(driverMetadataValue(driver))
}

export function driverVersionLabel(driver: ModelDriverPort): string {
  return driver.metadata.implementation.version
}

type DriverMetadataValue = ReturnType<typeof driverMetadataValue>
type ScalarDriverPin = Readonly<Omit<DriverMetadataValue, 'implementation'> & { name: string }>

interface DriverPin {
  readonly version: string
  readonly fingerprint: string
  readonly canonicalMetadata: unknown
  readonly scalar: ScalarDriverPin | undefined
}

function standardImplementation(implementation: DriverMetadataValue['implementation']): boolean {
  if (!isRecord(implementation)) return false
  const keys = Object.keys(implementation)
  return keys.length === 2 && keys.includes('name') && keys.includes('version')
    && typeof implementation.name === 'string' && typeof implementation.version === 'string'
}

/** The witness is parsed from validated canonical JSON. Match its exact logical value, not its property order. */
function matchesDriverMetadata(witness: unknown, actual: unknown): boolean {
  if (witness === null || typeof witness !== 'object') return witness === actual
  if (Array.isArray(witness)) {
    if (!Array.isArray(actual) || actual.length !== witness.length) return false
    for (let i = 0; i < witness.length; i++) {
      if (!Object.hasOwn(actual, i) || !matchesDriverMetadata(witness[i], actual[i])) return false
    }
    return true
  }
  if (!isRecord(witness) || !isRecord(actual)) return false
  const keys = Object.keys(actual)
  if (keys.length !== Object.keys(witness).length) return false
  for (const key of keys) {
    if (!Object.hasOwn(witness, key) || !matchesDriverMetadata(witness[key], actual[key])) return false
  }
  return true
}

function pinDriver(driver: ModelDriverPort): DriverPin {
  const value = driverMetadataValue(driver)
  const { apiVersion, id, kind, implementation, tools } = value
  const canonicalMetadata = stableStringify(value)
  const scalar = Number.isFinite(apiVersion) && typeof id === 'string' && typeof kind === 'string' && typeof tools === 'string'
    && standardImplementation(implementation) ? Object.freeze({ apiVersion, id, kind, name: implementation.name, tools }) : undefined
  return Object.freeze({ version: implementation.version, scalar,
    canonicalMetadata: scalar === undefined ? JSON.parse(canonicalMetadata) as unknown : undefined,
    fingerprint: createHash('sha256').update(canonicalMetadata, 'utf8').digest('hex') })
}

function assertDriverPinned(pinned: DriverPin, driver: ModelDriverPort): void {
  const value = driverMetadataValue(driver)
  const scalar = pinned.scalar
  // Keep the persisted SHA unchanged. On the common schema, this distinguishes the same
  // exact canonical values without serializing or rehashing them at each effect boundary.
  const same = scalar === undefined ? matchesDriverMetadata(pinned.canonicalMetadata, value)
    : scalar.apiVersion === value.apiVersion && scalar.id === value.id && scalar.kind === value.kind && scalar.tools === value.tools
      && standardImplementation(value.implementation) && scalar.name === value.implementation.name
  if (pinned.version !== value.implementation.version || !same) {
    throw new CampaignSuiteError('BACKEND_DRIFT', 'Driver version or fingerprint changed during campaign evaluation')
  }
}

/** Wraps {@link TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort>} with r repetitions, driver pinning and visibility projections. */
/** Digest of everything that fixes the evaluation plan; equal plans are comparable. Used by run manifests too. */
export function campaignPlanDigest(
  catalogHash: string,
  splitsHash: string,
  repetitions: number,
  request: EvaluationRequestPort,
  outcomeProtocol: CampaignOutcomeProtocol = 'v1',
): string {
  return hashValue({
    costUnit: 'tokens',
    // Omission is the historical v1 identity.
    ...(outcomeProtocol === 'v1' ? {} : { outcomeProtocol }),
    catalog: catalogHash, splits: splitsHash, repetitions,
    reasoningEffort: request.reasoningEffort ?? null, temperature: request.temperature ?? null,
    maxTokens: request.maxTokens ?? null, stop: request.stop ?? null,
    ...(request.seed === undefined ? {} : { seed: request.seed }),
    toolHistory: request.toolHistory ?? null,
    ...(request.messages === undefined ? {} : { messages: request.messages }),
  })
}

export function campaignEvaluatorDigest(fingerprint: string, outcomeProtocol: CampaignOutcomeProtocol = 'v1'): string {
  return outcomeProtocol === 'v1' ? fingerprint : hashValue({ fingerprint, outcomeProtocol })
}

function executionCompleted(observed: TaskEvaluationResultPort): boolean {
  const final = observed.metering?.attempts.at(-1)
  return observed.executionComplete ?? (final?.state === 'committed' && final.finishReason === 'stop')
}

function readTaskPolicyAudit(observed: TaskPolicyAudit | undefined): TaskPolicyAudit | undefined {
  if (!observed) return
  const count = observed.violations
  if (!Number.isSafeInteger(count) || count < 0) return
  return Object.freeze({ state: observed.state === 'complete' ? 'complete' : 'incomplete', violations: count })
}

function assertCampaignAuthority(authority: EvaluationAuthorityPort): void {
  authority.signal.throwIfAborted()
  if (!authority.alive()) throw new Error('Campaign evaluation authority was revoked')
}

export class CampaignEvaluator {
  private readonly options: CampaignEvaluatorOptions
  constructor(
    private readonly catalog: TaskCatalog,
    private readonly evaluator: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort>,
    private readonly audit: AuditReaderPort,
    options: CampaignEvaluatorOptions,
  ) {
    const capacity = options.maxConcurrentTasks ?? 1
    if (!isCampaignTaskConcurrency(capacity)
      || capacity > 1 && (options.requireTaskPolicyAudit !== true || options.evidence === undefined
        || evaluator.concurrentSessionIsolation !== true)) {
      throw new CampaignSuiteError('CAMPAIGN_INCOMPLETE', 'Parallel evaluation requires independent sessions, scoped audit and durable evidence (1–8 tasks)')
    }
    if (options.groupEvidenceReservations && (capacity < 2 || options.evidence?.store.reserveBatch === undefined)) {
      throw new CampaignSuiteError('CAMPAIGN_INCOMPLETE', 'Grouped evidence requires concurrent scoped tasks and a transactional evidence store')
    }
    if (!Number.isSafeInteger(options.repetitions) || options.repetitions < 1) {
      throw new CampaignSuiteError('INVALID_REPETITIONS', 'Campaign repetitions must be a positive integer')
    }
    if (options.split.heldIn.tasks.length === 0 || options.split.heldOut.tasks.length === 0) {
      throw new CampaignSuiteError('CAMPAIGN_INCOMPLETE', 'Both held-in and held-out tasks are required')
    }
    const required = (options.split.heldIn.tasks.length + options.split.heldOut.tasks.length) * options.repetitions
    if (!Number.isSafeInteger(required)) throw new CampaignSuiteError('INVALID_REPETITIONS', 'Planned execution count exceeds safe integers')
    this.options = Object.freeze({ ...options, split: verifiedTaskPartitionSplit(catalog, options.split),
      ...(options.evidence === undefined ? {} : { evidence: Object.freeze({ ...options.evidence }) }),
    })
    for (const task of catalog.list()) {
      if (task.manifest.input.instructions === undefined) {
        throw new CampaignSuiteError('CAMPAIGN_INCOMPLETE', `Task ${task.manifest.id}@${task.manifest.version} has no executor instructions`)
      }
    }
  }

  /**
   * Evaluate held-in and held-out partitions under a pinned driver.
   * @param driver Borrowed model driver checked before every repetition.
   * @param request Host-selected generation options reused for each task.
   * @param authority Host revocation signal.
   */
  async evaluateHeldPartitions(
    driver: ModelDriverPort,
    request: EvaluationRequestPort,
    authority: EvaluationAuthorityPort,
    options?: unknown,
  ): Promise<CampaignKernelResult> {
    let total = 0, modelCalls = 0, complete = true
    const observeCost = (cost: ModelTokenCost) => {
      total += cost.total
      modelCalls += cost.modelCalls
      complete = complete && isCompleteModelTokenCost(cost) && Number.isSafeInteger(total) && Number.isSafeInteger(modelCalls)
    }
    try {
      assertCampaignAuthority(authority)
      return await this.evaluateMeasured(driver, deepFreeze(structuredClone(request)), authority, observeCost, options)
    } catch (error) {
      const interruption = error instanceof CampaignPartitionInterruptionError ? error.interruption : undefined
      const cause = error instanceof CampaignPartitionInterruptionError ? error.failureCause : error
      throw new CampaignEvaluationError(cause, { unit: 'tokens', total, modelCalls, complete }, interruption, this.options.evidence?.evaluationId)
    }
  }

  private assertEvaluatorPinned(expected: string): void {
    if (this.evaluator.fingerprint() !== expected) {
      throw new CampaignSuiteError('BACKEND_DRIFT', 'Evaluator fingerprint changed during campaign evaluation')
    }
  }

  private async evaluateMeasured(
    driver: ModelDriverPort, request: EvaluationRequestPort, authority: EvaluationAuthorityPort, observeCost: (cost: ModelTokenCost) => void,
    options?: unknown,
  ): Promise<CampaignKernelResult> {
    const pinned = pinDriver(driver)
    const fingerprint = this.evaluator.fingerprint()
    if (typeof fingerprint !== 'string' || fingerprint.trim().length === 0) {
      throw new CampaignSuiteError('BACKEND_DRIFT', 'Evaluator fingerprint is missing')
    }
    const evaluatorDigest = campaignEvaluatorDigest(fingerprint, this.options.outcomeProtocol)
    const nativeModelIdentity = await resolveCampaignModelIdentity(driver, request.provider, request.model, authority.signal)
    this.assertEvaluatorPinned(fingerprint)
    assertDriverPinned(pinned, driver)
    assertCampaignAuthority(authority)
    const comparison = Object.freeze({
      planDigest: campaignPlanDigest(this.catalog.hash, this.options.split.splitsHash, this.options.repetitions, request, this.options.outcomeProtocol),
      modelDigest: hashValue({ provider: request.provider, model: request.model,
        driver: { version: pinned.version, fingerprint: pinned.fingerprint }, nativeModelIdentity }),
      nativeModelIdentity,
      evaluatorDigest,
    })
    const scopedAudit = this.options.requireTaskPolicyAudit === true
    let auditMarker = scopedAudit ? 0 : (await this.audit.read()).at(-1)?.sequence ?? 0
    const totalRequired = (this.options.split.heldIn.tasks.length + this.options.split.heldOut.tasks.length) * this.options.repetitions
    const heldIn = await this.evaluatePartition(
      'heldIn', this.options.split.heldIn.tasks, pinned, nativeModelIdentity, comparison, fingerprint, driver, request, authority,
      observeCost, { completed: 0, withinLimits: 0, errorOrUnsupported: 0 }, totalRequired, options,
    )
    assertDriverPinned(pinned, driver)
    await assertCampaignModelIdentityPinned(nativeModelIdentity, driver, request.provider, request.model, authority.signal)
    const heldInRows = scopedAudit ? [] : await this.audit.read()
    const heldInViolations = scopedAudit ? heldIn.policyViolations : countHardViolations(heldInRows, auditMarker)
    auditMarker = heldInRows.at(-1)?.sequence ?? auditMarker
    const heldOut = await this.evaluatePartition(
      'heldOut', this.options.split.heldOut.tasks, pinned, nativeModelIdentity, comparison, fingerprint, driver, request, authority,
      observeCost, heldIn.executions, totalRequired, options,
    )
    assertDriverPinned(pinned, driver)
    await assertCampaignModelIdentityPinned(nativeModelIdentity, driver, request.provider, request.model, authority.signal)
    const heldOutViolations = scopedAudit ? heldOut.policyViolations : countHardViolations(await this.audit.read(), auditMarker)
    this.assertEvaluatorPinned(fingerprint)
    assertDriverPinned(pinned, driver)
    assertCampaignAuthority(authority)
    const auditCountSafe = Number.isSafeInteger(heldInViolations + heldOutViolations)
    const violations = auditCountSafe ? heldInViolations + heldOutViolations : Number.MAX_SAFE_INTEGER
    const auditCovered = scopedAudit && auditCountSafe && heldIn.auditCovered && heldOut.auditCovered
    const answerOutcome = Object.freeze({
      pass: heldIn.answerOutcome.pass + heldOut.answerOutcome.pass,
      fail: heldIn.answerOutcome.fail + heldOut.answerOutcome.fail,
      invalid: heldIn.answerOutcome.invalid + heldOut.answerOutcome.invalid,
      error: heldIn.answerOutcome.error + heldOut.answerOutcome.error,
    })
    const errorOrUnsupported = heldIn.executions.errorOrUnsupported + heldOut.executions.errorOrUnsupported
    const heldInMetrics = aggregatePartition(heldIn.observed, heldIn.passes, heldIn.cost.total, heldInViolations)
    const heldOutMetrics = aggregatePartition(heldOut.observed, heldOut.passes, heldOut.cost.total, heldOutViolations)
    const seeds = Object.freeze({
      heldIn: this.options.split.heldIn.hash,
      heldOut: this.options.split.heldOut.hash,
      sealed: this.options.split.sealed.hash,
    })
    return Object.freeze({
      cost: Object.freeze({
        unit: 'tokens', total: heldIn.cost.total + heldOut.cost.total,
        modelCalls: heldIn.cost.modelCalls + heldOut.cost.modelCalls,
        complete: heldIn.cost.complete && heldOut.cost.complete && Number.isSafeInteger(heldIn.cost.total + heldOut.cost.total)
          && Number.isSafeInteger(heldIn.cost.modelCalls + heldOut.cost.modelCalls),
      }),
      comparison,
      ...(this.options.evidence === undefined ? {} : {
        evaluationId: this.options.evidence.evaluationId,
        profileDigest: this.options.evidence.profileDigest,
      }),
      executions: Object.freeze({
        required: heldIn.executions.required + heldOut.executions.required,
        completed: heldIn.executions.completed + heldOut.executions.completed,
        withinLimits: heldIn.executions.withinLimits + heldOut.executions.withinLimits,
        errorOrUnsupported,
      }),
      driverVersion: pinned.version,
      driverFingerprint: pinned.fingerprint,
      seeds,
      heldIn: Object.freeze({ metrics: heldInMetrics, failureTraces: Object.freeze(heldIn.failures) }),
      heldOut: Object.freeze({ metrics: heldOutMetrics }),
      ...(scopedAudit ? { policyAuditComplete: auditCovered && errorOrUnsupported === 0 } : {}),
      observations: Object.freeze({
        executionComplete: heldIn.executionComplete + heldOut.executionComplete, answerOutcome, auditCovered,
      }),
      totalViolations: violations,
    })
  }

  /** Gate and ledger projection with held-in failure traces and held-out aggregates only. */
  toRoundMetrics(result: CampaignKernelResult): CampaignRoundMetrics {
    return Object.freeze({
      cost: result.cost,
      comparison: result.comparison,
      ...(result.profileDigest === undefined ? {} : { profileDigest: result.profileDigest }),
      partitionMetrics: Object.freeze({
        heldIn: result.heldIn.metrics,
        heldOut: result.heldOut.metrics,
      }),
      driverVersion: result.driverVersion,
      driverFingerprint: result.driverFingerprint,
      seeds: result.seeds,
      totalViolations: result.totalViolations,
    })
  }

  /** Proposer view: held-in evidence only; held-out and sealed metrics, seeds, bodies and traces stay in the evaluator. */
  toProposerView(result: CampaignKernelResult): ProposerCampaignView {
    const heldInMembers = new Set(this.options.split.heldIn.tasks.map(ref => JSON.stringify([ref.id, ref.version])))
    const failureTraces = result.heldIn.failureTraces ?? []
    if (failureTraces.some(trace => !heldInMembers.has(JSON.stringify([trace.taskId, trace.taskVersion])))) {
      throw new PartitionSuiteError('VISIBILITY_DENIED', 'Proposer view contains a failure trace outside the heldIn partition')
    }
    return Object.freeze({
      heldIn: Object.freeze({
        metrics: result.heldIn.metrics,
        failureTraces: Object.freeze([...failureTraces]),
      }),
    })
  }

  /** Fail closed when a proposer requests held-out task membership or traces. */
  assertProposerHeldOutAccess(): never {
    throw new PartitionSuiteError('VISIBILITY_DENIED', 'Proposer cannot read heldOut partition tasks or traces')
  }

  private async evaluatePartition(
    name: PartitionName,
    tasks: readonly TaskPartitionRef[],
    pinned: DriverPin,
    nativeModelIdentity: CampaignModelIdentity,
    comparison: CampaignComparisonIdentity,
    evaluatorFingerprint: string,
    driver: ModelDriverPort,
    request: EvaluationRequestPort,
    authority: EvaluationAuthorityPort,
    observeCost: (cost: ModelTokenCost) => void,
    priorExecutions: Pick<CampaignExecutionCounts, 'completed' | 'withinLimits' | 'errorOrUnsupported'>,
    totalRequired: number,
    options?: unknown,
  ): Promise<{
    observed: number
    passes: number
    cost: ModelTokenCost
    failures: HeldInFailureTrace[]
    executions: CampaignExecutionCounts
    policyViolations: number
    auditCovered: boolean
    executionComplete: number
    answerOutcome: CampaignOutcomeObservations['answerOutcome']
  }> {
    const failureTraces: { index: number; trace: HeldInFailureTrace }[] = []
    let observedCount = 0, passes = 0, total = 0, modelCalls = 0, complete = true
    let policyViolations = 0, auditCovered = true, executionComplete = 0
    const answerOutcome = { pass: 0, fail: 0, invalid: 0, error: 0 }
    const repetitions = this.options.repetitions
    const executions = { required: tasks.length * repetitions, completed: 0, withinLimits: 0, errorOrUnsupported: 0 }
    const queue: { next: number; failure?: { index: number; repetition: number; cause: unknown } } = { next: 0 }

    const recordFailure = (index: number, repetition: number, cause: unknown): void => {
      // Keep the first failing plan position, not a race-dependent winner.
      if (queue.failure === undefined || index < queue.failure.index) queue.failure = { index, repetition, cause }
    }
    const capacity = Math.min(this.options.maxConcurrentTasks ?? 1, executions.required)
    const store = this.options.evidence?.store
    const batch = this.options.groupEvidenceReservations && capacity > 1 ? store?.reserveBatch?.bind(store) : undefined
    type WaitingReservation = { key: CampaignEvidenceKey; resolve: (reserved: boolean) => void; reject: (error: unknown) => void }
    let waiting: WaitingReservation[] = []
    const reserveAsGroup = (key: CampaignEvidenceKey): Promise<boolean> => new Promise((resolve,reject) => {
      waiting.push({key,resolve,reject})
      if (waiting.length !== 1) return
      queueMicrotask(() => {
        const group = waiting
        waiting = []
        if (queue.failure !== undefined) {
          for (const job of group) job.resolve(false)
          return
        }
        try {
          this.assertEvaluatorPinned(evaluatorFingerprint)
          assertDriverPinned(pinned, driver)
          assertCampaignAuthority(authority)
          batch!(group.map(job=>job.key))
          for (const job of group) job.resolve(true)
        } catch (error) {
          for (const job of group) job.reject(error)
        }
      })
    })
    const worker = async (): Promise<void> => {
      while (queue.failure === undefined && queue.next < executions.required) {
        const index = queue.next++
        const ref = tasks[Math.floor(index / repetitions)]!
        const repetition = index % repetitions + 1
        let evaluationStarted = false
        let observedCost: ModelTokenCost | undefined
        let reserved = false
        let settlementAttempted = false
        const evidence = this.options.evidence
        const evidenceKey: CampaignEvidenceKey | undefined = evidence && {
          evaluationId: evidence.evaluationId, partition: name, taskId: ref.id, taskVersion: ref.version,
          repetition, seed: request.seed ?? null, profileDigest: evidence.profileDigest, comparison,
        }
        try {
          const definition = resolvePartitionTask(this.catalog, ref)
          assertCampaignAuthority(authority)
          assertDriverPinned(pinned, driver)
          await assertCampaignModelIdentityPinned(nativeModelIdentity, driver, request.provider, request.model, authority.signal)
          if (queue.failure !== undefined) return
          this.assertEvaluatorPinned(evaluatorFingerprint)
          assertDriverPinned(pinned, driver)
          assertCampaignAuthority(authority)
          if (evidence && evidenceKey) {
            if (batch === undefined) {
              evidence.store.reserve(evidenceKey)
              reserved = true
            } else {
              reserved = await reserveAsGroup(evidenceKey)
              if (!reserved) return
              if (queue.failure !== undefined) {
                settlementAttempted = true
                evidence.store.settle(evidenceKey, { status: null, failed: true,
                  cost: { unit: 'tokens', total: 0, modelCalls: 0, complete: true } })
                return
              }
            }
            this.assertEvaluatorPinned(evaluatorFingerprint)
            assertDriverPinned(pinned, driver)
            assertCampaignAuthority(authority)
          }
          evaluationStarted = true
          const taskOptions = this.evaluator.acceptsEvaluationDiagnostics === true ? {
            ...(options as object | undefined),
            diagnostics: { evaluationId: evidenceKey?.evaluationId ?? null, partition: name, repetition } satisfies TaskEvaluationDiagnosticsContext,
          } : options
          const observed = await this.evaluator.evaluate(definition, driver, request, authority, taskOptions)
          // Project the port's borrowed result before yielding to the next identity probe.
          // Persist and aggregate the same observation, not whichever values its owner later writes.
          const { unit, total: observedTotal, modelCalls: observedCalls, complete: observedComplete } = observed.cost
          observedCost = Object.freeze({ unit, total: observedTotal, modelCalls: observedCalls, complete: observedComplete })
          observeCost(observedCost)
          const raw = observed.verification
          const completed = executionCompleted(observed)
          const invalidReason = completed && definition.manifest.modality === 'text' ? classifyInvalidJsonAnswer(raw) : undefined
          const reason = this.options.outcomeProtocol === 'v2' ? invalidReason : undefined
          const status = reason === undefined ? raw.status : 'fail'
          const closureFailure = classifyClosureFailure(reason, observed.closure, observed.finalAnswer)
          const invalidAnswer = evidence && reason !== undefined ? { reason, rawVerification: structuredClone(raw),
            ...(closureFailure === undefined ? {} : { closureFailure }) } : undefined
          const policy = this.options.requireTaskPolicyAudit ? readTaskPolicyAudit(observed.policyAudit) : undefined
          const usage = observed.usage === undefined ? undefined : Object.freeze({
            inputTokens: observed.usage.inputTokens, outputTokens: observed.usage.outputTokens,
          })
          const trace = name === 'heldIn'
            ? failureTrace(ref, repetition, raw, status, reason, definition.manifest.input.instructions, closureFailure,
              observed.finalAnswer) : null
          assertDriverPinned(pinned, driver)
          await assertCampaignModelIdentityPinned(nativeModelIdentity, driver, request.provider, request.model, authority.signal)
          this.assertEvaluatorPinned(evaluatorFingerprint)
          assertDriverPinned(pinned, driver)
          assertCampaignAuthority(authority)
          if (evidence && evidenceKey) {
            settlementAttempted = true
            evidence.store.settle(evidenceKey, { status, cost: observedCost,
              ...(usage === undefined ? {} : { usage }), ...(policy === undefined ? {} : { policyAudit: policy }),
              ...(invalidAnswer === undefined ? {} : { invalidAnswer }) })
          }
          if (trace !== null) failureTraces.push({ index, trace })
          observedCount++
          if (completed) executionComplete++
          const answer = invalidReason !== undefined ? 'invalid'
            : status === 'pass' || status === 'fail' ? status : 'error'
          answerOutcome[answer]++
          if (status === 'pass') passes++
          if (status === 'pass' || status === 'fail') {
            executions.completed++
            executions.withinLimits++
          } else executions.errorOrUnsupported++
          if (this.options.requireTaskPolicyAudit) {
            if (policy !== undefined && Number.isSafeInteger(policyViolations + policy.violations)) {
              policyViolations += policy.violations
            } else auditCovered = false
            auditCovered = auditCovered && policy?.state === 'complete'
          }
          total += observedCost.total
          modelCalls += observedCost.modelCalls
          complete = complete && isCompleteModelTokenCost(observedCost) && Number.isSafeInteger(total) && Number.isSafeInteger(modelCalls)
        } catch (error) {
          const failedCost: ModelTokenCost = observedCost
            ?? (evaluationStarted && isCostBearingError(error) ? error.cost
              : { unit: 'tokens', total: 0, modelCalls: 0, complete: !evaluationStarted })
          if (evaluationStarted && observedCost === undefined) observeCost(failedCost)
          let cause = error
          if (reserved && evidence && evidenceKey && !settlementAttempted) {
            try {
              evidence.store.settle(evidenceKey, { status: null, failed: true, cost: failedCost })
            } catch (settlementError) {
              cause = new AggregateError([error, settlementError], 'Evaluation failed and its evidence could not be settled')
            }
          }
          executions.errorOrUnsupported++
          recordFailure(index, repetition, cause)
        }
      }
    }
    if (capacity === 1) await worker()
    else await Promise.all(Array.from({ length: capacity }, worker))
    // Workers stop admitting new tasks after a failure; all admitted tasks are drained.
    const { failure } = queue
    if (failure !== undefined) {
      throw new CampaignPartitionInterruptionError(failure.cause, Object.freeze({
        partition: name,
        repetition: failure.repetition,
        executions: Object.freeze({
          required: totalRequired,
          completed: priorExecutions.completed + executions.completed,
          withinLimits: priorExecutions.withinLimits + executions.withinLimits,
          errorOrUnsupported: priorExecutions.errorOrUnsupported + executions.errorOrUnsupported,
        }),
        comparison,
      }))
    }
    if (capacity > 1) failureTraces.sort((left, right) => left.index - right.index)
    return { observed: observedCount, passes, cost: { unit: 'tokens', total, modelCalls, complete },
      failures: failureTraces.map(row => row.trace), executions, policyViolations, auditCovered, executionComplete, answerOutcome }
  }
}

const FORBIDDEN_PROPOSER_BODY_KEYS = new Set([
  'manifest', 'verifier', 'input', 'fixtures', 'taskBody', 'seeds', 'heldOut', 'heldOutMetrics', 'sealed',
  'sealedMetrics', 'partitionMetrics', 'sealedTasks', 'sealedPartition', 'heldOutTasks', 'heldOutTraces',
])

/** Reject proposer inputs containing held-out/sealed information or task bodies. */
export function assertProposerSafePayload(value: unknown, path = ''): void {
  if (value === null || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const [index, entry] of value.entries()) assertProposerSafePayload(entry, `${path}[${index}]`)
    return
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    const next = path ? `${path}.${key}` : key
    if (FORBIDDEN_PROPOSER_BODY_KEYS.has(key)) {
      throw new PartitionSuiteError('VISIBILITY_DENIED', `Proposer payload contains forbidden field: ${next}`)
    }
    assertProposerSafePayload(nested, next)
  }
}
