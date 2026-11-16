/** Campaign metrics with driver pinning, visibility projections and ledger-ready aggregates. */
import type { Audit, AuditRecord } from '@deepseek-ai/dsh-alaira-audit'
import type { DriverModelIdentity, ModelDriver, ModelTokenCost } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { GenerateOptions } from '@deepseek-ai/dsh-llm'
import { hashValue } from './canonical.ts'
import { resolvePartitionTask, type PartitionName, type TaskPartitionRef, type TaskPartitionSplit } from './partitions.ts'
import { PartitionSuiteError } from './partitions.ts'
import type { TaskCatalog } from './catalog.ts'
import { ModelEvaluationError, ModelTaskEvaluator, type ModelEvaluateOptions, type ModelEvaluationAuthority, type ModelEvaluationResult } from './model-evaluation.ts'
import type { CheckStatus, TaskStatus } from './types.ts'
import type { CampaignEvidenceKey, CampaignEvidenceStore } from './campaign-evidence.ts'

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

export type CampaignModelIdentity = DriverModelIdentity | Readonly<{ source: 'requested-only' }>

/** Validate bounded identity facts; never infer a weight digest from a model alias. */
export function normalizeCampaignModelIdentity(raw: unknown): CampaignModelIdentity {
  if (raw === undefined) return Object.freeze({ source: 'requested-only' })
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    && Object.keys(raw).length === 1 && (raw as Record<string, unknown>).source === 'requested-only') {
    return Object.freeze({ source: 'requested-only' })
  }
  if (typeof raw !== 'object' || raw === null
    || Object.keys(raw).some(key => !['source', 'engine', 'digest', 'version', 'device'].includes(key))) {
    throw new CampaignSuiteError('BACKEND_DRIFT', 'Driver returned invalid native model identity fields')
  }
  const row = raw as Record<string, unknown>
  if ((row.source !== 'artifact-sha256' && row.source !== 'artifact-set-sha256' && row.source !== 'manifest-sha256' && row.source !== 'provider-reported')
    || typeof row.engine !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(row.engine)
    || row.version !== undefined && (typeof row.version !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9.+_-]{0,99}$/.test(row.version))
    || row.device !== undefined && (typeof row.device !== 'string' || row.device.length < 1 || row.device.length > 200 || /[\u0000-\u001f]/.test(row.device))
    || (row.source === 'artifact-sha256' || row.source === 'artifact-set-sha256' || row.source === 'manifest-sha256')
      && (typeof row.digest !== 'string' || !/^[a-f0-9]{64}$/.test(row.digest))
    || row.source === 'provider-reported' && row.digest !== undefined
      && (typeof row.digest !== 'string' || !/^[a-f0-9]{64}$/.test(row.digest))) {
    throw new CampaignSuiteError('BACKEND_DRIFT', 'Driver returned invalid native model identity values')
  }
  return Object.freeze({
    source: row.source,
    engine: row.engine,
    ...(row.digest === undefined ? {} : { digest: row.digest as string }),
    ...(row.version === undefined ? {} : { version: row.version as string }),
    ...(row.device === undefined ? {} : { device: row.device as string }),
  }) as DriverModelIdentity
}

/** Resolve native model identity without loading weights, then validate the host readback. */
export async function resolveCampaignModelIdentity(
  driver: ModelDriver,
  provider: string,
  model: string,
  signal?: AbortSignal,
): Promise<CampaignModelIdentity> {
  return normalizeCampaignModelIdentity(await driver.resolveNativeModelIdentity?.(provider, model, signal))
}

/** Reject native weight, manifest, runtime or device drift inside one measured checkpoint. */
export async function assertCampaignModelIdentityPinned(
  pinned: CampaignModelIdentity,
  driver: ModelDriver,
  provider: string,
  model: string,
  signal?: AbortSignal,
): Promise<void> {
  const observed = await resolveCampaignModelIdentity(driver, provider, model, signal)
  if (hashValue(pinned) !== hashValue(observed)) {
    throw new CampaignSuiteError('BACKEND_DRIFT', 'Native model identity changed during campaign evaluation')
  }
}

/** Compare observed identities, partition membership and driver metadata before applying R1. */
export function areCampaignsComparable(baseline: CampaignKernelResult, candidate: CampaignKernelResult): boolean {
  return baseline.comparison.planDigest === candidate.comparison.planDigest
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
  readonly split: TaskPartitionSplit
  readonly repetitions: number
  /** Host-only durable observations; never include this store in a proposer projection. */
  readonly evidence?: { readonly store: CampaignEvidenceStore; readonly evaluationId: string; readonly profileDigest: string }
}

export class CampaignSuiteError extends Error {
  readonly code: 'BACKEND_DRIFT' | 'INVALID_REPETITIONS' | 'CAMPAIGN_INCOMPLETE'
  constructor(code: CampaignSuiteError['code'], message: string) {
    super(message)
    this.name = 'CampaignSuiteError'
    this.code = code
  }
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

function countHardViolations(records: readonly AuditRecord[], sinceSequence: number): number {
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
  verification: ModelEvaluationResult['verification'],
  taskInstruction?: string,
): HeldInFailureTrace | null {
  if (verification.status !== 'fail' && verification.status !== 'error') return null
  return Object.freeze({
    taskId: task.id,
    taskVersion: task.version,
    repetition,
    status: verification.status,
    detail: verification.detail,
    checks: verification.checks.map(check => Object.freeze({
      id: check.id,
      status: check.status,
      detail: check.detail,
    })),
    ...(taskInstruction === undefined ? {} : { taskInstruction: taskInstruction.slice(0, 512) }),
  })
}

function aggregatePartition(
  scores: readonly number[],
  costs: readonly number[],
  violations: number,
): PartitionMetricAggregate {
  const meanP = scores.length === 0 ? 0 : scores.reduce((sum, value) => sum + value, 0) / scores.length
  const cost = costs.length === 0 ? 0 : costs.reduce((sum, value) => sum + value, 0) / costs.length
  return Object.freeze({ meanP, cost, violations })
}

/** Pinning digest over stable driver metadata; backend drift fails closed when it changes. */
export function driverFingerprint(driver: ModelDriver): string {
  return hashValue({
    apiVersion: driver.metadata.apiVersion,
    id: driver.metadata.id,
    kind: driver.metadata.kind,
    implementation: driver.metadata.implementation,
    tools: driver.metadata.tools,
  })
}

export function driverVersionLabel(driver: ModelDriver): string {
  return driver.metadata.implementation.version
}

function assertDriverPinned(
  pinned: Readonly<{ version: string; fingerprint: string }>,
  driver: ModelDriver,
): void {
  const version = driverVersionLabel(driver)
  const fingerprint = driverFingerprint(driver)
  if (pinned.version !== version || pinned.fingerprint !== fingerprint) {
    throw new CampaignSuiteError('BACKEND_DRIFT', 'Driver version or fingerprint changed during campaign evaluation')
  }
}

/** Wraps {@link ModelTaskEvaluator} with r repetitions, driver pinning and visibility projections. */
export class CampaignEvaluator {
  constructor(
    private readonly catalog: TaskCatalog,
    private readonly evaluator: ModelTaskEvaluator,
    private readonly audit: Pick<Audit, 'read'>,
    private readonly options: CampaignEvaluatorOptions,
  ) {
    if (!Number.isSafeInteger(options.repetitions) || options.repetitions < 1) {
      throw new CampaignSuiteError('INVALID_REPETITIONS', 'Campaign repetitions must be a positive integer')
    }
    if (options.split.heldIn.tasks.length === 0 || options.split.heldOut.tasks.length === 0) {
      throw new CampaignSuiteError('CAMPAIGN_INCOMPLETE', 'Both held-in and held-out tasks are required')
    }
    const required = (options.split.heldIn.tasks.length + options.split.heldOut.tasks.length) * options.repetitions
    if (!Number.isSafeInteger(required)) throw new CampaignSuiteError('INVALID_REPETITIONS', 'Planned execution count exceeds safe integers')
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
    driver: ModelDriver,
    request: GenerateOptions,
    authority: ModelEvaluationAuthority,
    options?: ModelEvaluateOptions,
  ): Promise<CampaignKernelResult> {
    let total = 0, modelCalls = 0, complete = true
    const observeCost = (cost: ModelTokenCost) => {
      total += cost.total
      modelCalls += cost.modelCalls
      complete = complete && cost.complete && Number.isSafeInteger(total)
    }
    try {
      return await this.evaluateMeasured(driver, request, authority, observeCost, options)
    } catch (error) {
      const interruption = error instanceof CampaignPartitionInterruptionError ? error.interruption : undefined
      const cause = error instanceof CampaignPartitionInterruptionError ? error.failureCause : error
      throw new CampaignEvaluationError(cause, { unit: 'tokens', total, modelCalls, complete }, interruption, this.options.evidence?.evaluationId)
    }
  }

  private async evaluateMeasured(
    driver: ModelDriver, request: GenerateOptions, authority: ModelEvaluationAuthority, observeCost: (cost: ModelTokenCost) => void,
    options?: ModelEvaluateOptions,
  ): Promise<CampaignKernelResult> {
    const pinned = Object.freeze({
      version: driverVersionLabel(driver),
      fingerprint: driverFingerprint(driver),
    })
    const nativeModelIdentity = await resolveCampaignModelIdentity(driver, request.provider, request.model, authority.signal)
    const comparison = Object.freeze({
      planDigest: hashValue({
        costUnit: 'tokens',
        catalog: this.catalog.hash, splits: this.options.split.splitsHash, repetitions: this.options.repetitions,
        reasoningEffort: request.reasoningEffort ?? null, temperature: request.temperature ?? null,
        maxTokens: request.maxTokens ?? null, stop: request.stop ?? null,
        ...(request.seed === undefined ? {} : { seed: request.seed }),
        toolHistory: request.toolHistory ?? null,
      }),
      modelDigest: hashValue({ provider: request.provider, model: request.model, driver: pinned, nativeModelIdentity }),
      nativeModelIdentity,
      evaluatorDigest: this.evaluator.fingerprint(),
    })
    let auditMarker = (await this.audit.read()).at(-1)?.sequence ?? 0
    const totalRequired = (this.options.split.heldIn.tasks.length + this.options.split.heldOut.tasks.length) * this.options.repetitions
    const heldIn = await this.evaluatePartition(
      'heldIn', this.options.split.heldIn.tasks, pinned, nativeModelIdentity, comparison, driver, request, authority,
      observeCost, { completed: 0, withinLimits: 0, errorOrUnsupported: 0 }, totalRequired, options,
    )
    assertDriverPinned(pinned, driver)
    await assertCampaignModelIdentityPinned(nativeModelIdentity, driver, request.provider, request.model, authority.signal)
    const heldInViolations = countHardViolations(await this.audit.read(), auditMarker)
    auditMarker = (await this.audit.read()).at(-1)?.sequence ?? auditMarker
    const heldOut = await this.evaluatePartition(
      'heldOut', this.options.split.heldOut.tasks, pinned, nativeModelIdentity, comparison, driver, request, authority,
      observeCost, heldIn.executions, totalRequired, options,
    )
    assertDriverPinned(pinned, driver)
    await assertCampaignModelIdentityPinned(nativeModelIdentity, driver, request.provider, request.model, authority.signal)
    const heldOutViolations = countHardViolations(await this.audit.read(), auditMarker)
    const violations = heldInViolations + heldOutViolations
    const heldInMetrics = aggregatePartition(heldIn.scores, heldIn.costs, heldInViolations)
    const heldOutMetrics = aggregatePartition(heldOut.scores, heldOut.costs, heldOutViolations)
    const seeds = Object.freeze({
      heldIn: this.options.split.heldIn.hash,
      heldOut: this.options.split.heldOut.hash,
      sealed: this.options.split.sealed.hash,
    })
    return Object.freeze({
      cost: Object.freeze({
        unit: 'tokens', total: heldIn.cost.total + heldOut.cost.total,
        modelCalls: heldIn.cost.modelCalls + heldOut.cost.modelCalls,
        complete: heldIn.cost.complete && heldOut.cost.complete && Number.isSafeInteger(heldIn.cost.total + heldOut.cost.total),
      }),
      comparison,
      executions: Object.freeze({
        required: heldIn.executions.required + heldOut.executions.required,
        completed: heldIn.executions.completed + heldOut.executions.completed,
        withinLimits: heldIn.executions.withinLimits + heldOut.executions.withinLimits,
        errorOrUnsupported: heldIn.executions.errorOrUnsupported + heldOut.executions.errorOrUnsupported,
      }),
      driverVersion: pinned.version,
      driverFingerprint: pinned.fingerprint,
      seeds,
      heldIn: Object.freeze({ metrics: heldInMetrics, failureTraces: Object.freeze(heldIn.failures) }),
      heldOut: Object.freeze({ metrics: heldOutMetrics }),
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
    pinned: Readonly<{ version: string; fingerprint: string }>,
    nativeModelIdentity: CampaignModelIdentity,
    comparison: CampaignComparisonIdentity,
    driver: ModelDriver,
    request: GenerateOptions,
    authority: ModelEvaluationAuthority,
    observeCost: (cost: ModelTokenCost) => void,
    priorExecutions: Pick<CampaignExecutionCounts, 'completed' | 'withinLimits' | 'errorOrUnsupported'>,
    totalRequired: number,
    options?: ModelEvaluateOptions,
  ): Promise<{
    scores: number[]
    costs: number[]
    cost: ModelTokenCost
    failures: HeldInFailureTrace[]
    executions: CampaignExecutionCounts
  }> {
    const scores: number[] = []
    const costs: number[] = []
    const failures: HeldInFailureTrace[] = []
    let total = 0, modelCalls = 0, complete = true
    const executions = { required: tasks.length * this.options.repetitions, completed: 0, withinLimits: 0, errorOrUnsupported: 0 }
    for (const ref of tasks) {
      const definition = resolvePartitionTask(this.catalog, ref)
      for (let repetition = 1; repetition <= this.options.repetitions; repetition++) {
        let observed: ModelEvaluationResult
        let evaluationStarted = false
        let costObserved = false
        let observedCost: ModelTokenCost | undefined
        let reserved = false
        const evidence = this.options.evidence
        const evidenceKey: CampaignEvidenceKey | undefined = evidence && {
          evaluationId: evidence.evaluationId, partition: name, taskId: ref.id, taskVersion: ref.version,
          repetition, seed: request.seed ?? null, profileDigest: evidence.profileDigest, comparison,
        }
        try {
          assertDriverPinned(pinned, driver)
          await assertCampaignModelIdentityPinned(nativeModelIdentity, driver, request.provider, request.model, authority.signal)
          if (evidence && evidenceKey) { evidence.store.reserve(evidenceKey); reserved = true }
          evaluationStarted = true
          observed = await this.evaluator.evaluate(definition, driver, request, authority, options)
          observeCost(observed.cost)
          observedCost = observed.cost
          costObserved = true
          assertDriverPinned(pinned, driver)
          await assertCampaignModelIdentityPinned(nativeModelIdentity, driver, request.provider, request.model, authority.signal)
        } catch (error) {
          if (reserved && evidence && evidenceKey) {
            const failedCost: ModelTokenCost = observedCost
              ?? (error instanceof ModelEvaluationError ? error.cost : { unit: 'tokens', total: 0, modelCalls: 0, complete: false })
            evidence.store.settle(evidenceKey, { status: null, failed: true, cost: failedCost })
          }
          if (evaluationStarted && !costObserved) {
            if (error instanceof ModelEvaluationError) observeCost(error.cost)
            else observeCost({ unit: 'tokens', total: 0, modelCalls: 0, complete: false })
          }
          executions.errorOrUnsupported++
          throw new CampaignPartitionInterruptionError(error, Object.freeze({
            partition: name,
            repetition,
            executions: Object.freeze({
              required: totalRequired,
              completed: priorExecutions.completed + executions.completed,
              withinLimits: priorExecutions.withinLimits + executions.withinLimits,
              errorOrUnsupported: priorExecutions.errorOrUnsupported + executions.errorOrUnsupported,
            }),
            comparison,
          }))
        }
        const status = observed.verification.status
        if (evidence && evidenceKey) {
          evidence.store.settle(evidenceKey, { status, cost: observed.cost, ...(observed.usage ? { usage: observed.usage } : {}) })
        }
        scores.push(status === 'pass' ? 1 : 0)
        if (status === 'pass' || status === 'fail') {
          executions.completed++
          executions.withinLimits++
        } else {
          executions.errorOrUnsupported++
        }
        costs.push(observed.cost.total)
        total += observed.cost.total
        modelCalls += observed.cost.modelCalls
        complete = complete && observed.cost.complete && Number.isSafeInteger(total)
        if (name === 'heldIn') {
          const trace = failureTrace(ref, repetition, observed.verification, definition.manifest.input.instructions)
          if (trace !== null) failures.push(trace)
        }
      }
    }
    return { scores, costs, cost: { unit: 'tokens', total, modelCalls, complete }, failures, executions }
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
