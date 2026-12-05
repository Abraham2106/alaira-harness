/** Text-task evaluation through a pinned, network-disabled DSH SDK image. */
import { hashValue } from '../../tasks/canonical.ts'
import type { EvaluationAuthorityPort, EvaluationRequestPort, ModelDriverPort, ModelTokenCost, TaskEvaluationResultPort, TaskEvaluatorPort } from '../../tasks/ports.ts'
import type { IsolationConfig, TaskDefinition } from '../../tasks/types.ts'
import { evaluateTaskInVerifierChild } from '../../tasks/verifier-child-runner.ts'
import { DockerDshSdkRuntime } from './docker.ts'
import { DshSdkEvaluationError } from './evaluator.ts'
import type { DshTimeouts } from './runtime.ts'

export interface DockerDshSdkTextEvaluatorOptions {
  readonly isolation: IsolationConfig
  /** SDK entry already present in the immutable image. */
  readonly dshBin: string
  /** Persist this container name before creation so a host can recover it after a crash. */
  readonly reserve: (name: string) => void | Promise<void>
  /** Ordered patches already present in the immutable image. */
  readonly imagePatches?: readonly string[]
  /** Require the exact audited composition packaged in this trusted immutable image. */
  readonly auditDeployment?: { readonly image: string; readonly dshBin: string; readonly imagePatches: readonly string[] }
  readonly turnTimeoutMs?: number
  readonly timeouts?: DshTimeouts
}

/** Experimental text-only evaluator using only SDK code and patches already baked into a pinned image. */
export class DockerDshSdkTextEvaluator implements TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, never> {
  private readonly options: DockerDshSdkTextEvaluatorOptions

  constructor(options: DockerDshSdkTextEvaluatorOptions) {
    if (typeof options.reserve !== 'function') throw new Error('dsh-sdk: container reservation is required')
    if (options.turnTimeoutMs !== undefined && (!Number.isSafeInteger(options.turnTimeoutMs) || options.turnTimeoutMs < 1 || options.turnTimeoutMs > 4_294_967_295)) {
      throw new Error('dsh-sdk: invalid turn timeout')
    }
    const auditDeployment = options.auditDeployment
    if (auditDeployment !== undefined && (
      !/^sha256:[a-f0-9]{64}$/.test(auditDeployment.image)
      || auditDeployment.image !== options.isolation.image
      || auditDeployment.dshBin !== options.dshBin
      || auditDeployment.imagePatches.length === 0
      || auditDeployment.imagePatches.length !== options.imagePatches?.length
      || auditDeployment.imagePatches.some((path, index) => path !== options.imagePatches?.[index])
    )) {
      throw new Error('dsh-sdk: audited deployment does not match the pinned image, entry or patches')
    }
    this.options = {
      ...options, isolation: Object.freeze({ ...options.isolation }),
      ...(auditDeployment === undefined ? {} : { auditDeployment: Object.freeze({
        ...auditDeployment, imagePatches: Object.freeze([...auditDeployment.imagePatches]),
      }) }),
      ...(options.imagePatches === undefined ? {} : { imagePatches: Object.freeze([...options.imagePatches]) }),
      ...(options.timeouts === undefined ? {} : { timeouts: Object.freeze({ ...options.timeouts }) }),
    }
  }

  /** Digest of the pinned image and configured process; the Docker engine itself is not attested. */
  fingerprint(): string {
    return hashValue({
      version: 'docker-dsh-sdk-text-v1', isolation: this.options.isolation, dshBin: this.options.dshBin,
      imagePatches: this.options.imagePatches ?? [], turnTimeoutMs: this.options.turnTimeoutMs ?? null,
      timeouts: this.options.timeouts ?? null,
      ...(this.options.auditDeployment === undefined ? {} : { auditDeployment: this.options.auditDeployment }),
    })
  }

  async evaluate(
    definition: TaskDefinition, _driver: ModelDriverPort, request: EvaluationRequestPort, authority: EvaluationAuthorityPort,
  ): Promise<TaskEvaluationResultPort> {
    if (request.seed !== undefined || request.temperature !== undefined || request.stop !== undefined
      || request.reasoningEffort !== undefined || request.toolHistory !== undefined || request.messages !== undefined) {
      throw new Error('dsh-sdk: requested generation settings are not supported by this evaluator')
    }
    const { manifest } = definition
    if (definition.unsupportedReason !== null || manifest.modality !== 'text' || manifest.input.instructions === undefined) {
      throw new Error('dsh-sdk: only supported text tasks with instructions are accepted')
    }
    authority.signal.throwIfAborted()
    if (!authority.alive()) throw new Error('dsh-sdk: evaluation authority is unavailable')
    const signal = AbortSignal.any([authority.signal, AbortSignal.timeout(this.options.turnTimeoutMs ?? 600_000)])
    let cost: ModelTokenCost = { unit: 'tokens', total: 0, modelCalls: 0, complete: false }
    let runtime: DockerDshSdkRuntime | undefined
    let failure: unknown
    try {
      runtime = await DockerDshSdkRuntime.start(this.options.isolation, this.options.dshBin,
        { provider: request.provider, model: request.model, ...(request.maxTokens === undefined ? {} : { maxTokens: request.maxTokens }) },
        manifest.input.fixtures, {
          signal, reserve: this.options.reserve, ...(this.options.timeouts === undefined ? {} : { timeouts: this.options.timeouts }),
          ...(this.options.imagePatches === undefined ? {} : { imagePatches: this.options.imagePatches }),
        })
      const turn = await runtime.prompt(manifest.input.instructions, signal)
      const total = turn.inputTokens + turn.outputTokens
      if (!Number.isSafeInteger(total)) throw new Error('dsh-sdk: invalid token total')
      cost = { unit: 'tokens', total, modelCalls: turn.modelCalls, complete: false }
      if (!authority.alive()) throw new Error('dsh-sdk: evaluation authority was revoked')
      const policyAudit = this.options.auditDeployment === undefined ? undefined
        : await runtime.readEvaluationAudit(turn.sessionId, signal)
      if (!authority.alive()) throw new Error('dsh-sdk: evaluation authority was revoked')
      await runtime.close()
      runtime = undefined
      signal.throwIfAborted()
      const verification = await evaluateTaskInVerifierChild(definition, { text: turn.finalResponse }, { signal })
      signal.throwIfAborted()
      if (!authority.alive()) throw new Error('dsh-sdk: evaluation authority was revoked')
      return { cost, verification, ...(policyAudit === undefined ? {} : { policyAudit }), usage: { inputTokens: turn.inputTokens, outputTokens: turn.outputTokens } }
    } catch (error) {
      failure = error
      throw new DshSdkEvaluationError(error, cost)
    } finally {
      if (runtime !== undefined) {
        try { await runtime.close() } catch (cleanupError) {
          const cause = failure === undefined ? cleanupError : new AggregateError([failure, cleanupError], 'dsh-sdk: evaluation and cleanup failed')
          throw new DshSdkEvaluationError(cause, cost)
        }
      }
    }
  }
}
