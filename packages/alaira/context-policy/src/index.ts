/** Opt-in context admission over existing Agent request and LLM stream extension points. */
import { Context, Service, type Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-agent'
import { LlmError } from '@deepseek-ai/dsh-llm'
import { admitRequest, parseLimits, parseOverlays, resolvePolicy } from './policy.ts'
import type { ContextLimits, ContextOverlay, ContextPolicySnapshot } from './types.ts'
export type * from './types.ts'

declare module '@deepseek-ai/cordis' { interface Context { alairaContextPolicy: ContextPolicy } }

interface Config {
  /** Immutable owner-defined ceilings, never enlarged by editable overlay preferences. */
  deployment: ContextLimits
  /** Live versioned exact-route preferences; invalid tables are rejected as a whole. */
  overlays: Volatile<ContextOverlay[]>
}
const integer = z.number().step(1).min(1).required()
const Limits = z.object({ maxInputBytes: integer, maxEstimatedInputTokens: integer, maxOutputTokens: integer })
const Overlay = z.object({
  version: z.const(1).required(), id: z.string().required(), revision: integer, source: z.string().required(),
  provider: z.string().required(), model: z.string().required(), limits: Limits.required(),
})

/** Deployment bounds are fixed; the existing settings editor owns durable, atomic overlay changes. */
export class ContextPolicy extends Service {
  static inject = ['llm']
  static Config = z.object({
    deployment: z.transform(Limits, parseLimits, true).required(),
    overlays: z.transform(z.array(Overlay), parseOverlays, true).default([]).volatile(),
  })
  private readonly deployment: ContextLimits

  constructor(private readonly owner: Context, private readonly config: Config) {
    super(owner, 'alairaContextPolicy')
    for (const key of Object.keys(config)) if (!['deployment', 'overlays'].includes(key)) throw new Error('Unsupported context policy configuration field')
    this.deployment = parseLimits(config.deployment)
    parseOverlays(config.overlays.get())
    owner.on('agent/request', async ({ signal }, next) => {
      const proposed = await next()
      const state = await this.inspect(proposed.provider, proposed.model, signal)
      if (!state) return proposed
      signal.throwIfAborted()
      return { ...proposed, maxTokens: Math.min(proposed.maxTokens ?? state.applied.maxOutputTokens, state.applied.maxOutputTokens) }
    })
    owner.on('llm/stream', async function* (request, next) {
      const state = await owner.alairaContextPolicy.inspect(request.provider, request.model, request.signal)
      request.signal?.throwIfAborted()
      if (state) admitRequest(request, state)
      yield* next()
    })
  }

  /** Resolve an exact profile against current adapter metadata, without initiating generation.
   * @param provider Existing provider route; unconfigured routes pass through unchanged.
   * @param model Exact model id, never a fallback or wildcard.
   * @param signal Cancellation for adapter-owned metadata resolution.
   * @returns Current preferences, hash, applied bounds and known/unknown window; no transcript content.
   */
  async inspect(provider: string, model: string, signal?: AbortSignal): Promise<ContextPolicySnapshot | null> {
    const overlay = parseOverlays(this.config.overlays.get()).find(row => row.provider === provider && row.model === model)
    if (!overlay) return null
    signal?.throwIfAborted()
    const info = await this.owner.llm.resolveModelInfo(provider, model, signal)
    signal?.throwIfAborted()
    const current = parseOverlays(this.config.overlays.get()).find(row => row.provider === provider && row.model === model)
    if (JSON.stringify(current) !== JSON.stringify(overlay)) throw new LlmError('Context profile changed during request preparation; retry', 'INVALID_CONFIG')
    return resolvePolicy(overlay, this.deployment, info.context?.contextWindow)
  }
}
export default ContextPolicy
