/** Sealed partition checkpoints isolated from ordinary gate and proposer reads. */
import { isCostBearingError, type AuditReaderPort, type EvaluationAuthorityPort, type EvaluationRequestPort, type ModelDriverPort, type ModelTokenCost, type TaskEvaluatorPort } from './ports.ts'
import { isCompleteModelTokenCost } from './model-token-cost.ts'
import { createHash } from 'node:crypto'
import { hashValue } from './canonical.ts'
import { deepFreeze } from '../util.ts'
import type { TaskCatalog } from './catalog.ts'
import {
  resolvePartitionTask,
  verifiedTaskPartitionSplit,
  type TaskPartitionRef,
  type TaskPartitionSplit,
} from './partitions.ts'
import {
  CampaignSuiteError,
  assertCampaignModelIdentityPinned,
  driverFingerprint,
  driverVersionLabel,
  resolveCampaignModelIdentity,
  type PartitionMetricAggregate,
  type CampaignComparisonIdentity,
  type CampaignExecutionCounts,
} from './campaign-evaluator.ts'
import { SealedBudgetError, type OpenSealedBudget, type SealedBudgetStore } from '../stores/sealed-budget-store.ts'
import { parseSealedCheckpointFailureReceipt, parseSealedCheckpointReceipt } from './sealed-receipt.ts'
import type { TaskStatus } from './types.ts'

/** Preregistered checkpoint identity bound to one sealed member digest. */
export interface SealedCheckpointRegistration {
  readonly id: string
  readonly taskRefDigest: string
}

export interface SealedCheckpointServiceOptions {
  readonly split: TaskPartitionSplit
  readonly nSl: number
  readonly checkpoints: readonly SealedCheckpointRegistration[]
  readonly repetitions: number
  /** Host-fixed rollback comparison policies, one per preregistered check, when queries may later inform a decision. */
  readonly decisionPolicyDigests?: readonly string[]
}

/** Content-free independent checkpoint receipt; never an ordinary gate input. */
export interface SealedCheckpointResult {
  readonly checkpointId: string
  /** Exact snapshot revision supplied by the host; absent for standalone task evaluation. */
  readonly profileDigest?: string
  readonly taskRefDigest: string
  readonly metrics: PartitionMetricAggregate
  readonly cost: ModelTokenCost
  readonly executions: CampaignExecutionCounts
  readonly comparison: CampaignComparisonIdentity
  readonly driverVersion: string
  readonly driverFingerprint: string
  readonly outcomes: readonly { readonly repetition: number; readonly status: TaskStatus; readonly score: 0 | 1 }[]
}

/** Validated observations with digests of their exact receipt bytes, reservation and fixed budget policy. */
export interface StoredSealedCheckpoint {
  readonly result: SealedCheckpointResult
  readonly receiptDigest: string
  readonly executionDigest: string
  readonly policyDigest: string
}

/** Content-free failure details for a consumed sealed query; never a gate input. */
export interface SealedCheckpointFailureReceipt {
  readonly checkpointId: string
  readonly taskRefDigest: string
  readonly profileDigest?: string
  readonly cost: ModelTokenCost
  readonly executions: CampaignExecutionCounts
  readonly comparison: CampaignComparisonIdentity
  readonly driverVersion: string
  readonly driverFingerprint: string
  readonly outcomes: readonly { readonly repetition: number; readonly status: TaskStatus; readonly score: 0 | 1 }[]
  readonly failureCode: CampaignSuiteError['code'] | SealedSuiteError['code'] | 'EVALUATION_FAILED'
  readonly interruptedAt?: number
}

export interface StoredSealedCheckpointFailure {
  readonly failure: SealedCheckpointFailureReceipt
  readonly receiptDigest: string
  readonly executionDigest: string
  readonly policyDigest: string
}

/** Failed checkpoint retains measured tokens; its durable reservation is not refunded. */
export class SealedCheckpointEvaluationError extends Error {
  constructor(cause: unknown, readonly cost: ModelTokenCost, readonly failureReceipt?: SealedCheckpointFailureReceipt) {
    super(cause instanceof Error ? cause.message : 'Sealed checkpoint failed', { cause })
    this.name = 'SealedCheckpointEvaluationError'
  }
}

export class SealedSuiteError extends Error {
  readonly code: 'SEALED_BUDGET' | 'SEALED_CHECKPOINT' | 'VISIBILITY_DENIED'
  constructor(code: SealedSuiteError['code'], message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'SealedSuiteError'
    this.code = code
  }
}

function assertSealedAuthority(authority: EvaluationAuthorityPort): void {
  authority.signal.throwIfAborted()
  if (!authority.alive()) throw new SealedSuiteError('SEALED_CHECKPOINT', 'Sealed evaluation authority is unavailable')
}

function sealedFailureCode(error: unknown): SealedCheckpointFailureReceipt['failureCode'] {
  if (error instanceof CampaignSuiteError || error instanceof SealedSuiteError) return error.code
  return 'EVALUATION_FAILED'
}

interface MutableCheckpointProgress {
  readonly executions: { required: number; completed: number; withinLimits: number; errorOrUnsupported: number }
  readonly outcomes: { repetition: number; status: TaskStatus; score: 0 | 1 }[]
  interruptedAt?: number
}

/** Digest used when preregistering a sealed checkpoint for one partition member. */
export function sealedTaskRefDigest(ref: TaskPartitionRef): string {
  return hashValue({
    id: ref.id,
    version: ref.version,
    modality: ref.modality,
    manifestHash: ref.manifestHash,
  })
}

/**
 * Runs sealed tasks only at preregistered checkpoints with a hard query cap.
 * No sealed task bodies are exposed to proposer or ordinary gate readers.
 */
export class SealedCheckpointService {
  private readonly budget: SealedBudgetStore
  private readonly checkpointById: ReadonlyMap<string, TaskPartitionRef>
  private readonly options: SealedCheckpointServiceOptions
  constructor(
    private readonly catalog: TaskCatalog,
    private readonly evaluator: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort>,
    private readonly audit: AuditReaderPort,
    options: SealedCheckpointServiceOptions,
    openBudget: OpenSealedBudget,
  ) {
    if (!Number.isSafeInteger(options.nSl) || options.nSl < 0) {
      throw new SealedSuiteError('SEALED_BUDGET', 'Sealed checkpoint budget must be a non-negative integer')
    }
    if (options.checkpoints.length > options.nSl) {
      throw new SealedSuiteError('SEALED_BUDGET', 'Preregistered sealed checkpoints exceed n_sl budget')
    }
    if (!Number.isSafeInteger(options.repetitions) || options.repetitions < 1) {
      throw new SealedSuiteError('SEALED_CHECKPOINT', 'Sealed repetitions must be a positive safe integer')
    }
    const policies = options.decisionPolicyDigests
    if (policies !== undefined && (policies.some(digest => typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest))
      || new Set(policies).size !== policies.length)) {
      throw new SealedSuiteError('SEALED_CHECKPOINT', 'Invalid registered sealed decision policy digests')
    }
    // Sorted so the budget identity depends on the registered set, not on configuration order.
    const decisionPolicyDigests = policies === undefined ? undefined : Object.freeze([...policies].sort())
    const split = verifiedTaskPartitionSplit(catalog, options.split)
    const checkpoints = Object.freeze(options.checkpoints.map(({ id, taskRefDigest }) => Object.freeze({ id, taskRefDigest })))
    this.options = Object.freeze({ ...options, split, checkpoints, ...(decisionPolicyDigests === undefined ? {} : { decisionPolicyDigests }) })
    const sealedByDigest = new Map<string, TaskPartitionRef>()
    for (const ref of split.sealed.tasks) {
      sealedByDigest.set(sealedTaskRefDigest(ref), ref)
    }
    const checkpointById = new Map<string, TaskPartitionRef>()
    for (const checkpoint of checkpoints) {
      if (!/^[A-Za-z0-9_.-]{1,200}$/.test(checkpoint.id)) {
        throw new SealedSuiteError('SEALED_CHECKPOINT', 'Checkpoint id must be a bounded portable identifier')
      }
      if (checkpointById.has(checkpoint.id)) {
        throw new SealedSuiteError('SEALED_CHECKPOINT', `Duplicate sealed checkpoint id: ${checkpoint.id}`)
      }
      const ref = sealedByDigest.get(checkpoint.taskRefDigest)
      if (ref === undefined) {
        throw new SealedSuiteError('SEALED_CHECKPOINT', `Unknown sealed checkpoint digest for ${checkpoint.id}`)
      }
      checkpointById.set(checkpoint.id, ref)
    }
    this.checkpointById = checkpointById
    this.budget = openBudget(hashValue({
      catalog: catalog.hash, sealed: split.sealed.hash, nSl: options.nSl,
      repetitions: options.repetitions, checkpoints,
      ...(decisionPolicyDigests === undefined ? {} : { decisionPolicyDigests }),
    }), options.nSl)
  }

  /** Close this runner's budget connection; never disposes the borrowed driver or evaluator. */
  close(): void { this.budget.close() }

  /**
   * Read a completed preregistered query without another model call.
   * @param checkpointId One-use id from this runner's fixed policy.
   * @returns Validated stored observations and their receipt/execution/policy digests.
   */
  readCheckpoint(checkpointId: string): StoredSealedCheckpoint {
    const ref = this.checkpointById.get(checkpointId)
    if (!ref) throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-receipt: checkpoint is not preregistered')
    try {
      const stored = this.budget.read(checkpointId)
      const result = parseSealedCheckpointReceipt(stored.receipt)
      if (result.checkpointId !== checkpointId || result.taskRefDigest !== sealedTaskRefDigest(ref)
        || result.executions.required !== this.options.repetitions) throw new Error('sealed-receipt: registration differs')
      return { result, receiptDigest: createHash('sha256').update(stored.receipt, 'utf8').digest('hex'),
        executionDigest: stored.executionDigest, policyDigest: stored.policyDigest }
    } catch (error) {
      throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-receipt: trusted completed observations are unavailable', { cause: error })
    }
  }

  /** Read a failed consumed query without exposing task text or permitting a retry. */
  readFailureReceipt(checkpointId: string): StoredSealedCheckpointFailure {
    const ref = this.checkpointById.get(checkpointId)
    if (!ref) throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-receipt: checkpoint is not preregistered')
    try {
      const stored = this.budget.read(checkpointId)
      const failure = parseSealedCheckpointFailureReceipt(stored.receipt)
      if (failure.checkpointId !== checkpointId || failure.taskRefDigest !== sealedTaskRefDigest(ref)
        || failure.executions.required !== this.options.repetitions) throw new Error('sealed-receipt: registration differs')
      return { failure, receiptDigest: createHash('sha256').update(stored.receipt, 'utf8').digest('hex'),
        executionDigest: stored.executionDigest, policyDigest: stored.policyDigest }
    } catch (error) {
      throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-receipt: trusted failure observations are unavailable', { cause: error })
    }
  }

  /** Numeric-only listing safe for gate configuration; no task definitions. */
  listPreregisteredCheckpoints(): readonly { readonly id: string; readonly taskRefDigest: string }[] {
    return Object.freeze(this.options.checkpoints.map(checkpoint => Object.freeze({ ...checkpoint })))
  }

  /** Require one of the decision policies the host bound into this runner's one-use budget before evaluating. */
  assertDecisionPolicy(digest: string): void {
    if (this.options.decisionPolicyDigests?.includes(digest) !== true) {
      throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-regression: decision policy was not preregistered')
    }
  }

  /** Proposer and ordinary gate paths cannot enumerate sealed members. */
  exposeSealedTasksToProposer(): never {
    throw new SealedSuiteError('VISIBILITY_DENIED', 'Sealed partition tasks are not readable outside checkpoint execution')
  }

  /**
   * Execute one preregistered checkpoint and return aggregates only.
   * @param checkpointId Id from {@link listPreregisteredCheckpoints}.
   * @param driver Borrowed model driver pinned before and after each observed repetition.
   * @param unpinnedRequest Host-selected generation settings and actual profile prompts; only their digest is retained.
   * @param authority Host revocation authority, checked before reserving the one-use query.
   * @param profileDigest Archived snapshot revision observed by the host; standalone task evaluation may omit it.
   * @returns Numeric outcome, observed cost and identities; no task body or trace enters the ordinary cycle.
   */
  async runCheckpoint(
    checkpointId: string,
    driver: ModelDriverPort,
    unpinnedRequest: EvaluationRequestPort,
    authority: EvaluationAuthorityPort,
    profileDigest?: string,
  ): Promise<SealedCheckpointResult> {
    const ref = this.checkpointById.get(checkpointId)
    if (ref === undefined) {
      throw new SealedSuiteError('SEALED_CHECKPOINT', `Checkpoint is not preregistered: ${checkpointId}`)
    }
    assertSealedAuthority(authority)
    const request = deepFreeze(structuredClone(unpinnedRequest))
    const pinned = Object.freeze({
      version: driverVersionLabel(driver),
      fingerprint: driverFingerprint(driver),
    })
    if (typeof pinned.version !== 'string' || pinned.version.length < 1 || pinned.version.length > 200
      || profileDigest !== undefined && !/^[a-f0-9]{64}$/.test(profileDigest)) {
      throw new SealedSuiteError('SEALED_CHECKPOINT', 'Invalid driver version or sealed profile digest')
    }
    const evaluatorDigest = this.evaluator.fingerprint()
    if (typeof evaluatorDigest !== 'string' || !/^[a-f0-9]{64}$/.test(evaluatorDigest)) {
      throw new CampaignSuiteError('BACKEND_DRIFT', 'Sealed evaluator fingerprint is not a SHA-256 digest')
    }
    const nativeModelIdentity = await resolveCampaignModelIdentity(driver, request.provider, request.model, authority.signal)
    const definition = resolvePartitionTask(this.catalog, ref)
    if (definition.manifest.input.instructions === undefined) {
      throw new SealedSuiteError('SEALED_CHECKPOINT', 'Sealed task has no executor instructions')
    }
    const comparison = Object.freeze({
      planDigest: hashValue({ catalog: this.catalog.hash, task: sealedTaskRefDigest(ref), repetitions: this.options.repetitions,
        temperature: request.temperature ?? null, reasoningEffort: request.reasoningEffort ?? null,
        maxTokens: request.maxTokens ?? null,
        ...(request.seed === undefined ? {} : { seed: request.seed }),
        stop: request.stop ?? null, toolHistory: request.toolHistory ?? null }),
      modelDigest: hashValue({ provider: request.provider, model: request.model, driver: pinned, nativeModelIdentity }),
      nativeModelIdentity,
      evaluatorDigest,
    })
    const assertLive = (): void => {
      if (driverVersionLabel(driver) !== pinned.version || driverFingerprint(driver) !== pinned.fingerprint
        || this.evaluator.fingerprint() !== evaluatorDigest) {
        throw new CampaignSuiteError('BACKEND_DRIFT', 'Driver or evaluator identity changed during sealed checkpoint')
      }
      assertSealedAuthority(authority)
    }
    const executionDigest = hashValue({ comparison, profileDigest: profileDigest ?? null,
      ...(request.messages === undefined ? {} : { messages: request.messages }), maxTokens: request.maxTokens ?? null })
    assertLive()
    try {
      this.budget.reserve(checkpointId, executionDigest)
    } catch (error) {
      if (!(error instanceof SealedBudgetError)) throw error
      throw new SealedSuiteError('SEALED_BUDGET', error.message, { cause: error })
    }
    let total = 0, modelCalls = 0, complete = true
    const observe = (cost: ModelTokenCost) => {
      const validTotal = cost.unit === 'tokens' && Number.isSafeInteger(cost.total) && cost.total >= 0
        && Number.isSafeInteger(total + cost.total)
      const validCalls = cost.unit === 'tokens' && Number.isSafeInteger(cost.modelCalls) && cost.modelCalls >= 0
        && Number.isSafeInteger(modelCalls + cost.modelCalls)
      if (validTotal) total += cost.total
      if (validCalls) modelCalls += cost.modelCalls
      complete = complete && validTotal && validCalls && isCompleteModelTokenCost(cost)
    }
    const cost = (): ModelTokenCost => ({ unit: 'tokens', total, modelCalls, complete })
    let result: SealedCheckpointResult
    const progress: MutableCheckpointProgress = {
      executions: { required: this.options.repetitions, completed: 0, withinLimits: 0, errorOrUnsupported: 0 },
      outcomes: [],
    }
    try {
      const observed = await this.evaluateCheckpoint(
        checkpointId, ref, definition, pinned, nativeModelIdentity, comparison, driver, request, authority, assertLive, observe, cost, progress,
      )
      result = Object.freeze({ ...observed, ...(profileDigest === undefined ? {} : { profileDigest }) })
      assertLive()
    } catch (error) {
      const receipt = cost()
      const failure: SealedCheckpointFailureReceipt = Object.freeze({
        checkpointId,
        taskRefDigest: sealedTaskRefDigest(ref),
        ...(profileDigest === undefined ? {} : { profileDigest }),
        cost: receipt,
        executions: Object.freeze({ ...progress.executions }),
        comparison,
        driverVersion: pinned.version,
        driverFingerprint: pinned.fingerprint,
        outcomes: Object.freeze(progress.outcomes.map(outcome => Object.freeze({ ...outcome }))),
        failureCode: sealedFailureCode(error),
        ...(progress.interruptedAt === undefined ? {} : { interruptedAt: progress.interruptedAt }),
      })
      try { this.budget.settle(checkpointId, JSON.stringify({ status: 'failed', failure })) }
      catch (storageError) {
        throw new SealedCheckpointEvaluationError(
          new AggregateError([error, storageError], 'Sealed failure receipt could not be persisted'), receipt, failure,
        )
      }
      throw new SealedCheckpointEvaluationError(error, receipt, failure)
    }
    try { this.budget.settle(checkpointId, JSON.stringify({ status: 'completed', result })) }
    catch (error) { throw new SealedCheckpointEvaluationError(error, result.cost) }
    return result
  }

  private async evaluateCheckpoint(
    checkpointId: string, ref: TaskPartitionRef, definition: ReturnType<typeof resolvePartitionTask>,
    pinned: { readonly version: string; readonly fingerprint: string }, nativeModelIdentity: CampaignComparisonIdentity['nativeModelIdentity'], comparison: CampaignComparisonIdentity,
    driver: ModelDriverPort, request: EvaluationRequestPort, authority: EvaluationAuthorityPort,
    assertLive: () => void, observe: (cost: ModelTokenCost) => void, cost: () => ModelTokenCost,
    progress: MutableCheckpointProgress,
  ): Promise<SealedCheckpointResult> {
    let passes = 0
    const outcomes = progress.outcomes
    const executions = progress.executions
    assertLive()
    const auditStart = (await this.audit.read()).at(-1)?.sequence ?? 0
    for (let repetition = 1; repetition <= this.options.repetitions; repetition++) {
      let status: TaskStatus
      let evaluationStarted = false
      let costObserved = false
      try {
        assertLive()
        await assertCampaignModelIdentityPinned(nativeModelIdentity, driver, request.provider, request.model, authority.signal)
        assertLive()
        evaluationStarted = true
        const observed = await this.evaluator.evaluate(definition, driver, request, authority)
        observe(observed.cost)
        costObserved = true
        status = observed.verification.status
        assertLive()
        await assertCampaignModelIdentityPinned(nativeModelIdentity, driver, request.provider, request.model, authority.signal)
        assertLive()
      } catch (error) {
        if (evaluationStarted && !costObserved) {
          observe(isCostBearingError(error) ? error.cost : { unit: 'tokens', total: 0, modelCalls: 0, complete: false })
        }
        executions.errorOrUnsupported++
        outcomes.push({ repetition, status: 'error', score: 0 })
        progress.interruptedAt = repetition
        throw error
      }
      if (status === 'pass') passes++
      outcomes.push({ repetition, status, score: status === 'pass' ? 1 : 0 })
      if (status === 'pass' || status === 'fail') {
        executions.completed++
        executions.withinLimits++
      } else executions.errorOrUnsupported++
    }
    let violations = 0
    for (const record of await this.audit.read()) {
      if (record.sequence <= auditStart || record.fact.origin !== 'evaluation') continue
      const { phase, result, action } = record.fact
      if (phase === 'decision' && result === 'deny' || result === 'unavailable'
        && (action === 'evaluation-tool' || action === 'evaluation-model')) violations++
    }
    assertLive()
    const meanP = outcomes.length === 0 ? 0 : passes / outcomes.length
    const tokens = cost()
    return Object.freeze({ checkpointId, taskRefDigest: sealedTaskRefDigest(ref), comparison,
      driverVersion: pinned.version, driverFingerprint: pinned.fingerprint, executions: Object.freeze(executions),
      outcomes: Object.freeze(outcomes.map(outcome => Object.freeze({ ...outcome }))), cost: Object.freeze(tokens),
      metrics: Object.freeze({ meanP, cost: tokens.total / this.options.repetitions, violations }) })
  }
}
