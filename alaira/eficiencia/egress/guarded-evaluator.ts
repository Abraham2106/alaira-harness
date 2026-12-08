/**
 * Puts the egress gateway in front of an audited DSH evaluator used by the official campaign route.
 *
 * Each evaluation uses the same arguments (task, request, profile patch) for capture and live attempts:
 *   1. capture: DSH against the loopback stand-in, proxy in audit mode, to pin this evaluation's request shape;
 *   2. live: DSH against the enforced proxy, which alone holds the real key and forwards to the provider.
 * Both DSH evaluators reach only loopback routes with a dummy key, so there is no direct path to a provider.
 * A transient provider limit allows up to three live retries using the pinned scope. Daily and exhausted limits,
 * and refused requests, surface as egress errors. A completed live result is returned unchanged.
 * Not declared concurrency-isolated: the proxy authorizes one evaluation at a time, so the campaign runs serially.
 */
import { createHash } from 'node:crypto'
import { setTimeout } from 'node:timers/promises'
import { DshSdkEvaluationError } from '../../../alaira-core/src/hosts/dsh-sdk/evaluator.ts'
import type { TurnClosureEvidence } from '../../../alaira-core/src/tasks/ports.ts'
import { scopeFromCapture } from './capture-scope.ts'
import type { EgressProxy } from './proxy.ts'
import type { EgressScope, ForbiddenContent } from './policy.ts'
import { FixtureIndex } from './provenance.ts'
import type { RateLimitKind } from './rate-limit.ts'
import { parseOutboundRequest } from './request.ts'

const MAX_LIVE_RETRIES = 3

/** The subset of alaira-core's TaskEvaluatorPort this adapter needs (kept structural to avoid a core import). */
export interface AuditedEvaluator<O = unknown> {
  fingerprint(): string
  evaluate(definition: any, driver: any, request: any, authority: any, options?: O): Promise<any>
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

export interface GuardedEvaluatorOptions<O> {
  readonly capture: AuditedEvaluator<O>
  readonly live: AuditedEvaluator<O>
  readonly captureProxy: EgressProxy
  readonly liveProxy: EgressProxy
  readonly model: string
  readonly maxTokens: number | null
  readonly upstreamHost: string
  readonly forbidden: ForbiddenContent
  readonly onClosure?: (task: string, closure: TurnClosureEvidence) => void
  /** Defaults to an abortable timer. A replacement receives milliseconds and the evaluation signal. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

export class GuardedTaskEvaluator<O = unknown> {
  readonly #o: GuardedEvaluatorOptions<O>
  constructor(options: GuardedEvaluatorOptions<O>) { this.#o = options }

  /** The live evaluator's identity plus the gateway and its upstream: a guarded campaign never shares identity with a direct one. */
  fingerprint(): string {
    return createHash('sha256').update(JSON.stringify({ live: this.#o.live.fingerprint(), gateway: 'egress-capture-enforce-v1',
      upstream: this.#o.upstreamHost })).digest('hex')
  }

  async evaluate(definition: any, driver: any, request: any, authority: { readonly signal?: AbortSignal }, options?: O): Promise<any> {
    const input = definition?.manifest?.input
    if (definition?.manifest?.modality !== 'text' || typeof input?.instructions !== 'string') {
      throw new Error('guarded evaluator: only text tasks with instructions are supported')
    }
    const seed: EgressScope = { task: definition.manifest.id, arm: 'base', instructions: input.instructions, model: this.#o.model,
      maxTokens: request?.maxTokens ?? this.#o.maxTokens, toolsDigest: '', systemDigest: '', reminders: {}, skills: new Set(),
      fixtures: new FixtureIndex(input.fixtures ?? {}), forbidden: this.#o.forbidden }
    const captured = await this.#o.captureProxy.within(seed, () => this.#o.capture.evaluate(definition, driver, request, authority, options))
    const first = captured.report.captured[0]
    if (first === undefined) {
      throw new Error('guarded evaluator: the capture run sent no request', captured.result.status === 'rejected' ? { cause: captured.result.reason } : {})
    }
    // The output cap is DSH's own for this evaluation (campaigns may leave it unset): pin what the capture sent.
    const pinned = { ...scopeFromCapture(first, seed), maxTokens: (parseOutboundRequest(first, seed.instructions).maxTokens as number | null) ?? null }
    const sleep = this.#o.sleep ?? ((ms, signal) => setTimeout(ms, undefined, { signal }))
    const signal = authority?.signal
    for (let retries = 0; ; retries++) {
      signal?.throwIfAborted()
      const { result, report } = await this.#o.liveProxy.within(pinned,
        () => this.#o.live.evaluate(definition, driver, request, authority, options))
      const closure = result.status === 'fulfilled' ? result.value?.closure
        : result.reason instanceof DshSdkEvaluationError ? result.reason.closure : undefined
      if (closure !== undefined) {
        try { this.#o.onClosure?.(pinned.task, closure) }
        catch { process.emitWarning('egress: could not record DSH turn closure') }
      }
      if (report.blocked > 0) throw new EgressBlockedError([...new Set(report.violations.map(v => v.rule))], report.blocked)
      const { rateLimit, retryAfterSeconds } = report
      if (rateLimit === null) {
        if (result.status === 'rejected') throw result.reason
        return result.value
      }
      if (rateLimit === 'daily' || retries === MAX_LIVE_RETRIES) {
        throw new EgressRateLimitedError(rateLimit, retryAfterSeconds, result.status === 'rejected' ? result.reason : undefined)
      }
      signal?.throwIfAborted()
      await sleep(Math.min(retryAfterSeconds ?? 60, 300) * 1000, signal)
    }
  }
}
