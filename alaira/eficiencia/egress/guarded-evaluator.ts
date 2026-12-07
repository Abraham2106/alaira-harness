/**
 * Puts the egress gateway in front of an audited DSH evaluator used by the official campaign route.
 *
 * Each evaluation runs twice with the same arguments (task, request, profile patch):
 *   1. capture: DSH against the loopback stand-in, proxy in audit mode, to pin this evaluation's request shape;
 *   2. live: DSH against the enforced proxy, which alone holds the real key and forwards to the provider.
 * Both DSH evaluators reach only loopback routes with a dummy key, so there is no direct path to a provider.
 * The live result is returned unchanged; a refused request surfaces as an egress error, never as a task failure.
 * Not declared concurrency-isolated: the proxy authorizes one evaluation at a time, so the campaign runs serially.
 */
import { createHash } from 'node:crypto'
import { scopeFromCapture } from './capture-scope.ts'
import type { EgressProxy } from './proxy.ts'
import type { EgressScope, ForbiddenContent } from './policy.ts'
import { FixtureIndex } from './provenance.ts'
import { parseOutboundRequest } from './request.ts'

/** The subset of alaira-core's TaskEvaluatorPort this adapter needs (kept structural to avoid a core import). */
export interface AuditedEvaluator<O = unknown> {
  fingerprint(): string
  evaluate(definition: any, driver: any, request: any, authority: any, options?: O): Promise<any>
}

export class EgressBlockedError extends Error {
  constructor(readonly rules: readonly string[], readonly blocked: number) { super(`egress gateway refused ${blocked} request(s): ${rules.join(', ')}`) }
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
}

export class GuardedTaskEvaluator<O = unknown> {
  readonly #o: GuardedEvaluatorOptions<O>
  constructor(options: GuardedEvaluatorOptions<O>) { this.#o = options }

  /** The live evaluator's identity plus the gateway and its upstream: a guarded campaign never shares identity with a direct one. */
  fingerprint(): string {
    return createHash('sha256').update(JSON.stringify({ live: this.#o.live.fingerprint(), gateway: 'egress-capture-enforce-v1',
      upstream: this.#o.upstreamHost })).digest('hex')
  }

  async evaluate(definition: any, driver: any, request: any, authority: any, options?: O): Promise<any> {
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
    const live = await this.#o.liveProxy.within(pinned,
      () => this.#o.live.evaluate(definition, driver, request, authority, options))
    if (live.report.blocked > 0) throw new EgressBlockedError([...new Set(live.report.violations.map(v => v.rule))], live.report.blocked)
    if (live.result.status === 'rejected') throw live.result.reason
    return live.result.value
  }
}
