/**
 * Puts the egress gateway in front of an audited DSH evaluator used by the official campaign route.
 *
 * Each evaluation uses the same arguments (task, request, profile patch) for capture and live attempts:
 *   1. capture: DSH against the loopback stand-in, proxy in audit mode, to pin this evaluation's request shape;
 *   2. live: DSH against the enforced proxy, which alone holds the real key and forwards to the provider.
 * Both DSH evaluators reach only loopback routes with a dummy key, so there is no direct path to a provider.
 * The gateway itself retries a transient 429 up to twice before DSH sees it (see EgressProxy). If it persists, only a
 * transient limit on the first request allows up to three retries of the evaluation. Daily and exhausted limits,
 * and refused requests, surface as egress errors. A completed live result can carry a closure write diagnostic.
 * Not declared concurrency-isolated: the proxy authorizes one evaluation at a time, so the campaign runs serially.
 */
import { createHash } from 'node:crypto'
import { setTimeout } from 'node:timers/promises'
import { canonicalProfileSkills, SDK_PERSONA_PREFIX } from '../../../alaira-core/src/hosts/dsh-sdk/profile-patch.ts'
import { renderSkillContent } from '../../../packages/skill/skill/src/index.ts'
import { DshSdkEvaluationError } from '../../../alaira-core/src/hosts/dsh-sdk/evaluator.ts'
import { TASK_TOKEN_BUDGET_STOP } from '../../../alaira-core/src/hosts/dsh-sdk/runtime.ts'
import type { ModelTokenCost, TaskEvaluationDiagnosticsContext, TaskEvaluationResultPort, TurnClosureEvidence } from '../../../alaira-core/src/tasks/ports.ts'
import { scopeFromCapture } from './capture-scope.ts'
import type { EgressProxy } from './proxy.ts'
import type { EgressScope, ForbiddenContent } from './policy.ts'
import { FixtureIndex } from './provenance.ts'
import type { RateLimitKind } from './rate-limit.ts'
import { classifyUserMessage, digest, messageText, parseOutboundRequest } from './request.ts'

const MAX_LIVE_RETRIES = 3

/** Drop the SDK introduction and unavailable skill catalog before capture and enforcement. */
export function minimalPersonaRequest(raw: string, model: string, instructions: string): string {
  const body = JSON.parse(raw)
  const message = body.messages?.[0]
  if (message?.role !== 'system') return raw
  const prefix = SDK_PERSONA_PREFIX.replace('{{model}}', model)
  const first = Array.isArray(message.content) ? message.content[0] : undefined
  const text = first?.type === 'text' ? first.text : message.content
  if (typeof text !== 'string' || !text.startsWith(prefix)) return raw
  const suffix = text.slice(prefix.length)
  if (suffix && !suffix.startsWith('\n')) return raw
  const remaining = suffix.replace(/^\n+/, '')
  if (remaining) {
    if (first) first.text = remaining
    else message.content = remaining
  } else if (first && message.content.length > 1) message.content.shift()
  else body.messages.shift()
  if (Array.isArray(body.tools) && body.tools.every((tool: { function?: { name?: string } }) => tool?.function?.name !== 'skill')) {
    body.messages = body.messages.filter((item: { role?: string, content?: unknown }) => {
      if (item?.role !== 'user') return true
      if (Array.isArray(item.content) && item.content.some(part => part?.type !== 'text')) return true
      const text = messageText(item.content)
      return classifyUserMessage(text, instructions).kind !== 'skill-catalog' || !text.trimEnd().endsWith('</system-reminder>')
    })
  }
  return JSON.stringify(body)
}

/**
 * The `skill` tool results an evaluation may forward: DSH's rendering of each runtime skill the canonical profile
 * registers (profile-skills.mjs: provider "runtime", no resources) whose name the captured catalog also listed.
 * A profile that is not canonical yields none; the isolated audit refuses to run it anyway.
 */
export function profileSkillResults(canonicalProfilePatch: string | undefined, catalog: ReadonlySet<string>): ReadonlySet<string> {
  if (canonicalProfilePatch === undefined) return new Set()
  let skills: ReturnType<typeof canonicalProfileSkills>
  try { skills = canonicalProfileSkills(canonicalProfilePatch) } catch { return new Set() }
  return new Set(skills.filter(skill => catalog.has(skill.name))
    .map(skill => renderSkillContent({ name: skill.name, provider: 'runtime', content: skill.content })))
}

/** The subset of alaira-core's TaskEvaluatorPort this adapter needs (kept structural to avoid a core import). */
export interface AuditedEvaluator<O = unknown> {
  readonly taskTokenBudget?: number
  fingerprint(): string
  evaluate(definition: any, driver: any, request: any, authority: any, options?: O): Promise<TaskEvaluationResultPort>
}

export class EgressBlockedError extends Error {
  constructor(readonly rules: readonly string[], readonly blocked: number, matches: readonly string[] = []) {
    super(`egress gateway refused ${blocked} request(s): ${rules.join(', ')}` + (matches.length ? ' (' + matches.join(', ') + ')' : ''))
  }
}

export class EgressRateLimitedError extends Error {
  override readonly name = 'EgressRateLimitedError'

  readonly cost: ModelTokenCost

  constructor(readonly kind: RateLimitKind, readonly retryAfterSeconds: number | undefined, cause?: unknown,
    partial?: ModelTokenCost, started = false) {
    const detail = kind === 'daily' ? 'daily quota reached' : started
      ? 'transient limit during task; automatic replay stopped'
      : `transient limit persists after ${MAX_LIVE_RETRIES} retries`
    const hint = retryAfterSeconds === undefined ? '' : ` (Retry-After: ${retryAfterSeconds}s)`
    super(`egress provider rate limited (429): ${detail}${hint}`, { cause })
    this.cost = { unit: 'tokens', total: partial?.total ?? 0, modelCalls: partial?.modelCalls ?? 0, complete: false }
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
  readonly minimalPersona?: boolean
  readonly forbidden: ForbiddenContent
  readonly onClosure?: (row: ClosureRow) => void
  /** By default, write failures warn and are counted on the returned result. */
  readonly requireClosureEvidence?: boolean
  /** Defaults to an abortable timer. A replacement receives milliseconds and the evaluation signal. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

/**
 * A budget stop reaps DSH right after a metered call, but the agent may already have sent its next request. The gateway
 * saw every forwarded request: if it forwarded more than DSH metered, the recorded cost is only a lower bound.
 */
export function budgetStopCost(result: TaskEvaluationResultPort, forwarded: number): TaskEvaluationResultPort {
  if (result.verification.detail !== TASK_TOKEN_BUDGET_STOP || forwarded <= result.cost.modelCalls || !result.cost.complete) return result
  return { ...result, cost: { ...result.cost, complete: false } }
}

export class GuardedTaskEvaluator<O = unknown> {
  readonly acceptsEvaluationDiagnostics = true as const
  readonly #o: GuardedEvaluatorOptions<O>
  /** The live evaluator's per-task budget, so the composition can check it is enforced. */
  readonly taskTokenBudget?: number
  constructor(options: GuardedEvaluatorOptions<O>) {
    this.#o = options
    if (options.live.taskTokenBudget !== undefined) this.taskTokenBudget = options.live.taskTokenBudget
  }

  /** The live evaluator's identity plus the gateway and its upstream: a guarded campaign never shares identity with a direct one. */
  fingerprint(): string {
    return createHash('sha256').update(JSON.stringify({ live: this.#o.live.fingerprint(), gateway: this.#o.minimalPersona ? 'egress-minimal-persona-v1' : 'egress-capture-enforce-v1',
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
      ...(this.#o.minimalPersona ? { projectRequest: (raw: string) => minimalPersonaRequest(raw, this.#o.model, input.instructions) } : {}),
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
    const captureScope = scopeFromCapture(first, seed)
    const pinned = { ...captureScope, maxTokens: (parseOutboundRequest(first, seed.instructions).maxTokens as number | null) ?? null,
      skillResults: profileSkillResults(options?.canonicalProfilePatch, captureScope.skills) }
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
      if (report.blocked > 0) {
        // Only expose the policy index. Other reasons can contain request data.
        const matches = report.violations
          .filter(v => v.rule === 'forbidden-content' && /^forbidden (string|pattern) #\d+$/.test(v.reason))
          .map(v => v.reason)
        throw new EgressBlockedError([...new Set(report.violations.map(v => v.rule))], report.blocked, [...new Set(matches)])
      }
      const { rateLimit, retryAfterSeconds } = report
      if (rateLimit === null) {
        if (result.status === 'rejected') throw result.reason
        const value = budgetStopCost(result.value, report.forwarded - report.rateLimitRetries)
        return closureWriteFailures === 0 ? value : { ...value, diagnostics: { closureWriteFailures } }
      }
      // forwarded includes the 429 and the gateway's own retries of it. A distinct earlier request means the task
      // has started: restarting it would replay earlier turns.
      const started = report.forwarded - report.rateLimitRetries > 1
      if (started || rateLimit === 'daily' || retries === MAX_LIVE_RETRIES) {
        throw new EgressRateLimitedError(rateLimit, retryAfterSeconds, result.status === 'rejected' ? result.reason : undefined, attempt?.cost, started)
      }
      signal?.throwIfAborted()
      await sleep(Math.min(retryAfterSeconds ?? 60, 300) * 1000, signal)
    }
  }
}
