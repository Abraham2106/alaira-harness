/**
 * Puts the egress gateway in front of an audited DSH evaluator used by the official campaign route.
 *
 * Each evaluation uses the same arguments (task, request, profile patch) for capture and live attempts:
 *   1. capture: DSH against the loopback stand-in, proxy in audit mode, to pin this evaluation's request shape;
 *   2. live: DSH against the enforced proxy, which alone holds the real key and forwards to the provider.
 * Both DSH evaluators reach only loopback routes with a dummy key, so there is no direct path to a provider.
 * A transient provider limit allows up to three live retries using the pinned scope. Daily and exhausted limits,
 * and refused requests, surface as egress errors. A completed live result can carry a closure write diagnostic.
 * Not declared concurrency-isolated: the proxy authorizes one evaluation at a time, so the campaign runs serially.
 */
import { createHash } from 'node:crypto'
import { setTimeout } from 'node:timers/promises'
import { DshSdkEvaluationError } from '../../../alaira-core/src/hosts/dsh-sdk/evaluator.ts'
import type { TaskEvaluationDiagnosticsContext, TaskEvaluationResultPort, TurnClosureEvidence } from '../../../alaira-core/src/tasks/ports.ts'
import { scopeFromCapture } from './capture-scope.ts'
import type { EgressProxy } from './proxy.ts'
import type { EgressScope, ForbiddenContent } from './policy.ts'
import { FixtureIndex } from './provenance.ts'
import type { RateLimitKind } from './rate-limit.ts'
import { digest, parseOutboundRequest } from './request.ts'

const MAX_LIVE_RETRIES = 3

/** The subset of alaira-core's TaskEvaluatorPort this adapter needs (kept structural to avoid a core import). */
export interface AuditedEvaluator<O = unknown> {
  fingerprint(): string
  evaluate(definition: any, driver: any, request: any, authority: any, options?: O): Promise<TaskEvaluationResultPort>
}

export class EgressBlockedError extends Error {
  constructor(readonly rules: readonly string[], readonly blocked: number) { super(`egress gateway refused ${blocked} request(s): ${rules.join(', ')}`) }
}

export class EgressRateLimitedError extends Error {
  override readonly name = 'EgressRateLimitedError'

  constructor(readonly kind: RateLimitKind, readonly retryAfterSeconds: number | undefined, cause?: unknown) {
    const detail = kind === 'daily' ? 'daily quota reached' : `transient limit persists after ${MAX_LIVE_RETRIES} retries`
    const hint = retryAfterSeconds === undefined ? '' : ` (Retry-After: ${retryAfterSeconds}s)`
    super(`egress provider rate limited (429): ${detail}${hint}`, { cause })
  }
}

export interface ClosureRow {
  readonly at: string
  readonly task: string
  readonly taskVersion: string
  readonly evaluationId: string | null
  readonly partition: TaskEvaluationDiagnosticsContext['partition'] | null
  readonly repetition: number | null
  readonly profilePatchDigest: string
  readonly liveAttempt: number
  readonly closure: TurnClosureEvidence
}

interface GuardedEvaluationResult extends TaskEvaluationResultPort {
  readonly diagnostics?: { readonly closureWriteFailures: number }
}

export interface GuardedEvaluatorOptions<O> {
  readonly capture: AuditedEvaluator<O>
  readonly live: AuditedEvaluator<O>
  readonly captureProxy: EgressProxy
  readonly liveProxy: EgressProxy
  readonly model: string
  readonly maxTokens: number | null
  readonly upstreamHost: string
  readonly forbidden: ForbiddenContent
  readonly onClosure?: (row: ClosureRow) => void
  /** By default, write failures warn and are counted on the returned result. */
  readonly requireClosureEvidence?: boolean
  /** Defaults to an abortable timer. A replacement receives milliseconds and the evaluation signal. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

export class GuardedTaskEvaluator<O = unknown> {
  readonly acceptsEvaluationDiagnostics = true as const
  readonly #o: GuardedEvaluatorOptions<O>
  constructor(options: GuardedEvaluatorOptions<O>) { this.#o = options }

  /** The live evaluator's identity plus the gateway and its upstream: a guarded campaign never shares identity with a direct one. */
  fingerprint(): string {
    return createHash('sha256').update(JSON.stringify({ live: this.#o.live.fingerprint(), gateway: 'egress-capture-enforce-v1',
      upstream: this.#o.upstreamHost })).digest('hex')
  }

  async evaluate(definition: any, driver: any, request: any, authority: { readonly signal?: AbortSignal }, options?: O & {
    readonly canonicalProfilePatch?: string
    readonly diagnostics?: TaskEvaluationDiagnosticsContext
  }): Promise<GuardedEvaluationResult> {
    const input = definition?.manifest?.input
    if (definition?.manifest?.modality !== 'text' || typeof input?.instructions !== 'string') {
      throw new Error('guarded evaluator: only text tasks with instructions are supported')
    }
    const seed: EgressScope = { task: definition.manifest.id, arm: 'base', instructions: input.instructions, model: this.#o.model,
      maxTokens: request?.maxTokens ?? this.#o.maxTokens, toolsDigest: '', systemDigest: '', reminders: {}, skills: new Set(),
      fixtures: new FixtureIndex(input.fixtures ?? {}), forbidden: this.#o.forbidden }
    const linkage = {
      task: seed.task,
      taskVersion: definition.manifest.version,
      evaluationId: options?.diagnostics?.evaluationId ?? null,
      partition: options?.diagnostics?.partition ?? null,
      repetition: options?.diagnostics?.repetition ?? null,
      profilePatchDigest: digest(options?.canonicalProfilePatch ?? ''),
    }
    const captured = await this.#o.captureProxy.within(seed, () => this.#o.capture.evaluate(definition, driver, request, authority, options))
    const first = captured.report.captured[0]
    if (first === undefined) {
      throw new Error('guarded evaluator: the capture run sent no request', captured.result.status === 'rejected' ? { cause: captured.result.reason } : {})
    }
    // The output cap is DSH's own for this evaluation (campaigns may leave it unset): pin what the capture sent.
    const pinned = { ...scopeFromCapture(first, seed), maxTokens: (parseOutboundRequest(first, seed.instructions).maxTokens as number | null) ?? null }
    const sleep = this.#o.sleep ?? ((ms, signal) => setTimeout(ms, undefined, { signal }))
    const signal = authority?.signal
    let closureWriteFailures = 0
    for (let retries = 0; ; retries++) {
      signal?.throwIfAborted()
      const { result, report } = await this.#o.liveProxy.within(pinned,
        () => this.#o.live.evaluate(definition, driver, request, authority, options))
      const attempt = result.status === 'fulfilled' ? result.value
        : result.reason instanceof DshSdkEvaluationError ? result.reason : undefined
      const closure = attempt?.closure
      if (attempt !== undefined && closure !== undefined && this.#o.onClosure !== undefined) {
        try { this.#o.onClosure({ at: new Date().toISOString(), ...linkage, liveAttempt: retries + 1, closure }) }
        catch (cause) {
          closureWriteFailures++
          const message = 'egress: could not record DSH turn closure'
          if (this.#o.requireClosureEvidence) {
            throw new DshSdkEvaluationError(new Error(message, { cause }), attempt.cost, attempt.metering, closure)
          }
          process.emitWarning(message)
        }
      }
      if (report.blocked > 0) throw new EgressBlockedError([...new Set(report.violations.map(v => v.rule))], report.blocked)
      const { rateLimit, retryAfterSeconds } = report
      if (rateLimit === null) {
        if (result.status === 'rejected') throw result.reason
        return closureWriteFailures === 0 ? result.value : { ...result.value, diagnostics: { closureWriteFailures } }
      }
      if (rateLimit === 'daily' || retries === MAX_LIVE_RETRIES) {
        throw new EgressRateLimitedError(rateLimit, retryAfterSeconds, result.status === 'rejected' ? result.reason : undefined)
      }
      signal?.throwIfAborted()
      await sleep(Math.min(retryAfterSeconds ?? 60, 300) * 1000, signal)
    }
  }
}
