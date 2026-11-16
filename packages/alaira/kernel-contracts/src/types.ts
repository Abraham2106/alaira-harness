/** Driver metadata supplements the existing LLM and subagent protocols without redefining their payloads. */
import type { Branded } from '@deepseek-ai/dsh-brand'
import type { LlmAdapter, LlmFailure, ToolSchema } from '@deepseek-ai/dsh-llm'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import type { ResolvedSubagentStartRequest, SubagentProvider, SubagentRun, SubagentResult } from '@deepseek-ai/dsh-subagent'

/** Host-assigned registry identity, independent of a provider's native model id. */
export type DriverId = Branded<'AlairaDriverId'>
/** Host-assigned invocation identity used to correlate audit records. */
export type DriverRunId = Branded<'AlairaDriverRunId'>
/** Admission origin supplied by the host, never inferred from model output. */
export type DriverOrigin = 'local' | 'remote' | 'evaluation'
/** Versioned declaration; capabilities are claims until the corresponding implementation passes conformance. */
export interface DriverMetadata<K extends 'model' | 'agent' = 'model' | 'agent'> {
  /** Registry protocol version; not a native engine version. */
  readonly apiVersion: 1
  /** Host-selected identity unique within this driver kind. */
  readonly id: DriverId
  /** Determines the upstream operation protocol this registration implements. */
  readonly kind: K
  /** Adapter code identity; native readback belongs to individual audit records. */
  readonly implementation: Readonly<{ name: string; version: string }>
  /** Declared tool execution mechanism; it never grants authority. */
  readonly tools: 'declarative' | 'host-mediated' | 'externally-confined' | 'none'
  /** Transport forwards a request seed to the native sampler; not a determinism guarantee. */
  readonly samplingSeed?: 'uint32'
}
/** Host observation tying a requested model route to local bytes or native-provider readback. */
export type DriverModelIdentity =
  | Readonly<{ source: 'artifact-sha256' | 'artifact-set-sha256' | 'manifest-sha256'; engine: string; digest: string; version?: string; device?: string }>
  | Readonly<{ source: 'provider-reported'; engine: string; digest?: string; version?: string; device?: string }>
/** Model drivers emit tool calls; only the host executes them through its existing policy pipeline. */
export interface ModelDriver extends Pick<LlmAdapter, 'stream' | 'listModels' | 'resolveModel'> {
  /** Versioned registration declaration, without implicit readiness claims. */
  readonly metadata: DriverMetadata<'model'>
  /** Resolve content-free native model identity without loading weights; omission means route-only identity. */
  resolveNativeModelIdentity?(provider: string, model: string, signal?: AbortSignal): Promise<DriverModelIdentity | undefined>
  /** Cancel remaining operations and release owned resources; repeated calls join the same cleanup. */
  dispose(): Promise<void>
}
/** Agent drivers use the upstream parent, context, cancellation and owned-run lifecycle. */
export interface AgentDriverResult extends SubagentResult {
  /** Typed failure for cancellation/deadline or a failed child; excludes private causes. */
  readonly failure?: LlmFailure
}
/** Owned upstream run with an additional typed failure for evaluation and recovery. */
export interface AgentDriverRun extends SubagentRun {
  /** Upstream terminal result with an optional provider-neutral failure. */
  readonly result: Promise<AgentDriverResult>
}
/** Agent drivers preserve upstream context, capabilities and owned-run semantics. */
export interface AgentDriver extends Pick<SubagentProvider, 'name' | 'capabilities' | 'inheritsParentContext'> {
  /** Versioned declaration independent of caller permissions. */
  readonly metadata: DriverMetadata<'agent'>
  /**
   * Establish an owned run; failure before publication cleans partial resources.
   * @param request Existing subagent request with its single operation signal.
   * @returns Published run whose result and disposal retain their upstream semantics.
   */
  start(request: ResolvedSubagentStartRequest): Promise<AgentDriverRun>
  /** Cancel owned runs and await resource release; safe to repeat. */
  dispose(): Promise<void>
}
/** Existing model tool declaration, including its presentation-independent JSON schema. */
export type DriverTool = ToolSchema
/** Existing durable session event; drivers do not mint new persistence discriminators. */
export type DriverSessionEvent = SessionEvent
/** Content-free host audit input; native identity contains version/digest/device facts, not credentials. */
export interface DriverAuditRecord {
  /** Host-assigned correlation identity, shared by this invocation's records. */
  readonly runId: DriverRunId
  /** Existing session to which the invocation belongs. */
  readonly sessionId: SessionId
  /** Exact registered implementation selected before dispatch. */
  readonly driverId: DriverId
  /** Admission origin established by the host. */
  readonly origin: DriverOrigin
  /** Committed host observation; a failed write does not certify the phase. */
  readonly phase: 'started' | 'completed' | 'failed' | 'cancelled' | 'timeout'
  /** UTC ISO8601 observation time, validated by the durable writer. */
  readonly at: string
  /** Readback facts without file paths, prompts or authentication material. */
  readonly native: Readonly<{ engine: string; version: string; modelDigest?: string; device?: string }>
  /** Token and timing facts from the stream; omitted when no usage chunk was observed. */
  readonly usage?: Readonly<{ inputTokens: number; outputTokens: number; latencyMs: number }>
}
/** The host owns this writer; rejection prevents publication of a privileged outcome. */
export interface DriverAuditSink {
  /** Correlation fields merged into every routed stream append; may supplement the request session id. */
  readonly envelope?: Readonly<Partial<Pick<DriverAuditRecord, 'runId' | 'sessionId' | 'origin'>>>
  /**
   * Durably append an admitted record; never overwrite a prior record.
   * @param record Host-authored invocation facts without prompts, tool arguments or secrets.
   * @returns Fulfillment only after the append is committed.
   */
  append(record: DriverAuditRecord): Promise<void>
}
