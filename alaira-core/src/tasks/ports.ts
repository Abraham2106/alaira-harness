/**
 * Ports the core needs from a host that runs models and tools. Hosts adapt their own driver, request, audit and
 * evaluator types to these shapes; the core never imports a host package. Each port names only the fields the
 * core reads, so a host type with more fields is accepted as is.
 */
import type { TaskDefinition, TaskResult } from './types.ts'
import type { ModelTokenCost } from './model-token-cost.ts'
import type { PartitionName } from './partitions.ts'
export type { ModelTokenCost } from './model-token-cost.ts'

/**
 * Host width for task-scoped evaluation; deployments over this bound need a new resource policy.
 * @param value Proposed count of in-flight tasks.
 * @returns Whether the requested width is representable and bounded.
 */
export function isCampaignTaskConcurrency(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 8
}

/** Content-free identity of the weights a driver actually serves; absent means only the requested route is known. */
export type DriverModelIdentity =
  | Readonly<{ source: 'artifact-sha256' | 'artifact-set-sha256' | 'manifest-sha256', engine: string, digest: string, version?: string, device?: string }>
  | Readonly<{ source: 'provider-reported', engine: string, digest?: string, version?: string, device?: string }>

/** Driver declaration fields that enter comparability digests. */
export interface DriverMetadataPort {
  readonly apiVersion: number
  readonly id: string
  readonly kind: string
  readonly tools: string
  readonly implementation: { readonly name: string, readonly version: string }
}

/** A model driver as seen by the core: its declaration and an optional read-only identity probe. */
export interface ModelDriverPort {
  readonly metadata: DriverMetadataPort
  resolveNativeModelIdentity?(provider: string, model: string, signal?: AbortSignal): Promise<DriverModelIdentity | undefined>
}

/** Generation-plan fields that enter comparability digests. */
export interface EvaluationRequestPort {
  readonly provider: string
  readonly model: string
  readonly seed?: number
  readonly temperature?: number
  readonly maxTokens?: number
  readonly stop?: readonly string[]
  readonly reasoningEffort?: unknown
  readonly toolHistory?: unknown
  /** Conversation prefix; it enters the sealed reservation digest. */
  readonly messages?: readonly unknown[]
}

/** Host authority under which one evaluation runs; `alive` is checked synchronously before each step. */
export interface EvaluationAuthorityPort {
  readonly signal: AbortSignal
  alive(): boolean
}

/** Host diagnostics supplied as `options.diagnostics` for a campaign task. */
export interface TaskEvaluationDiagnosticsContext {
  readonly evaluationId: string | null
  readonly partition: PartitionName
  readonly repetition: number
}

/** Content-free observations from a model host. Null means the host did not expose a usable value. */
export interface ModelAttemptEvidence {
  readonly state: 'committed' | 'interrupted' | 'uncommitted'
  readonly turn: number | null
  readonly step: number | null
  readonly finishReason: 'stop' | 'tool-calls' | 'max-tokens' | 'aborted' | 'error' | null
  readonly generationId: null
  readonly uncachedInputTokens: number | null
  readonly outputTokens: number | null
  readonly cacheReadTokens: number | null
  readonly cacheWriteTokens: number | null
  readonly reportedTotalTokens: number | null
}

export interface ModelMeteringEvidence {
  readonly attempts: readonly ModelAttemptEvidence[]
  readonly retriesStarted: number
  readonly retryEvents: number
}

/** Content-free observations of an SDK prompt through session idle. */
export interface TurnClosureEvidence {
  readonly lastGeneration: {
    readonly finishReason: ModelAttemptEvidence['finishReason']
    readonly requestedTools: boolean | null
    readonly requestedToolCount: number | null
  }
  readonly turnEnd: {
    readonly reason: string | null
    /** The protocol reports a reason on turn/end and only a session-wide status separately. */
    readonly status: null
  }
  /** Zero-based index among observed assistant/message and assistant/attempt events. */
  readonly artifactMessageIndex: number | null
  readonly laterAssistantMessageOrGeneration: boolean | null
}

/** Bounded view of a text answer for held-in diagnostics. Not stored in content-free evidence; it may appear in the proposal record. */
export interface FinalAnswerSummary {
  /** First characters after leading whitespace. */
  readonly head: string
  readonly length: number
  readonly startsWithBrace: boolean
  readonly fenced: boolean
}

/** Content-free observations from a policy on the trusted evaluator side. */
export interface TaskPolicyAudit {
  readonly state: 'complete' | 'incomplete'
  readonly violations: number
}

/** Outcome of one task evaluation. */
export interface TaskEvaluationResultPort {
  readonly cost: ModelTokenCost
  readonly verification: TaskResult
  /** Host observation of a normal final response closure. Stream-based hosts can supply metering instead. */
  readonly executionComplete?: boolean
  readonly policyAudit?: TaskPolicyAudit
  readonly metering?: ModelMeteringEvidence
  readonly closure?: TurnClosureEvidence
  /** Text-modality hosts may summarize the final answer; the campaign shows it only for held-in failures. */
  readonly finalAnswer?: FinalAnswerSummary
  readonly usage?: { readonly inputTokens: number, readonly outputTokens: number }
}

/** Runs one task against one driver; implemented by the host (for example through an agent runtime). */
export interface TaskEvaluatorPort<D extends ModelDriverPort, R extends EvaluationRequestPort, O = unknown> {
  /** Trusted adapter promise: concurrent invocations have independent runtime sessions, authority, and receipts. */
  readonly concurrentSessionIsolation?: true
  /** The campaign can copy this evaluator's options and add per-task `diagnostics` to them. */
  readonly acceptsEvaluationDiagnostics?: true
  /** Stable digest of the evaluator's own behaviour; it enters every comparability check. */
  fingerprint(): string
  evaluate(
    definition: TaskDefinition,
    driver: D,
    request: R,
    authority: EvaluationAuthorityPort,
    options?: O,
  ): Promise<TaskEvaluationResultPort>
}

/** An evaluator failure that still knows how many tokens it consumed. */
export interface CostBearingError extends Error {
  readonly metering?: ModelMeteringEvidence
  readonly cost: ModelTokenCost
}

/** True for errors that carry a well-formed token cost, whatever host class raised them. */
export function isCostBearingError(error: unknown): error is CostBearingError {
  if (!(error instanceof Error)) return false
  const cost = (error as { cost?: unknown }).cost
  if (typeof cost !== 'object' || cost === null) return false
  const value = cost as Record<string, unknown>
  return value.unit === 'tokens' && typeof value.total === 'number' && typeof value.modelCalls === 'number'
    && typeof value.complete === 'boolean'
}

/** Audit fields the core inspects to count policy denials during an evaluation. */
export interface AuditRecordPort {
  readonly sequence: number
  readonly fact: {
    readonly action: string
    readonly result: string
    readonly phase?: string
    readonly origin?: string
  }
}

/** Read access to the host's append-only audit trail. */
export interface AuditReaderPort {
  read(): Promise<readonly AuditRecordPort[]>
}
