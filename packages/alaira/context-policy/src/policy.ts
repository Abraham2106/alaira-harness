import { createHash } from 'node:crypto'
import { LlmError } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions } from '@deepseek-ai/dsh-llm'
import { estimateContent } from '@deepseek-ai/dsh-token-meter/estimate'
import type { ContextLimits, ContextOverlay, ContextPolicySnapshot } from './types.ts'

function object(value: unknown, keys: readonly string[], path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) throw new Error(`${path}: expected plain object`)
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Error(`${path}.${key}: unsupported context setting`)
  return value as Record<string, unknown>
}
function integer(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new Error(`${path}: expected positive safe integer`)
  return value
}
function text(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 512 || /[\u0000-\u001f\u007f]/.test(value)) throw new Error(`${path}: expected bounded identifier`)
  return value
}

/** Parse all limits before publishing any overlay; unknown fields never disappear into defaults.
 * @param value Untrusted configuration input.
 * @returns A detached canonical limits object, or a content-free located error.
 */
export function parseLimits(value: unknown): ContextLimits {
  const limits = object(value, ['maxInputBytes', 'maxEstimatedInputTokens', 'maxOutputTokens'], 'limits')
  return {
    maxInputBytes: integer(limits.maxInputBytes, 'limits.maxInputBytes'),
    maxEstimatedInputTokens: integer(limits.maxEstimatedInputTokens, 'limits.maxEstimatedInputTokens'),
    maxOutputTokens: integer(limits.maxOutputTokens, 'limits.maxOutputTokens'),
  }
}

/** Validate the complete route table atomically, including version, identity and duplicate routes.
 * @param value Untrusted array from Loader or volatile settings.
 * @returns Canonical detached overlays; rejection does not modify the caller's active settings.
 */
export function parseOverlays(value: unknown): ContextOverlay[] {
  if (!Array.isArray(value) || value.length > 128) throw new Error('overlays: expected at most 128 entries')
  const routes = new Set<string>(), ids = new Set<string>()
  return value.map((entry: unknown) => {
    const row = object(entry, ['version', 'id', 'revision', 'source', 'provider', 'model', 'limits'], 'overlay')
    if (row.version !== 1) throw new Error('overlay.version: unsupported version')
    const id = text(row.id, 'overlay.id'), provider = text(row.provider, 'overlay.provider'), model = text(row.model, 'overlay.model')
    const route = JSON.stringify([provider, model])
    if (ids.has(id) || routes.has(route)) throw new Error('overlays: duplicate identity or exact route')
    ids.add(id); routes.add(route)
    return { version: 1, id, revision: integer(row.revision, 'overlay.revision'), source: text(row.source, 'overlay.source'), provider, model, limits: parseLimits(row.limits) }
  })
}

/** Resolve profile preferences under immutable deployment bounds and adapter-declared capacity.
 * @param overlay Canonical profile preferences.
 * @param deployment Hard host limits, independent of editable preferences.
 * @param backendWindow Current adapter window, omitted when not reported.
 * @returns Detached settings and their sources; no native context is resized.
 */
export function resolvePolicy(overlay: ContextOverlay, deployment: ContextLimits, backendWindow?: number): ContextPolicySnapshot {
  if (backendWindow !== undefined && (!Number.isSafeInteger(backendWindow) || backendWindow < 2)) throw new LlmError('Invalid adapter context capacity', 'INVALID_CONFIG')
  const sources: ContextPolicySnapshot['sources'] = { maxInputBytes: 'profile', maxEstimatedInputTokens: 'profile', maxOutputTokens: 'profile' }
  const applied = { ...overlay.limits }
  for (const key of Object.keys(applied) as (keyof ContextLimits)[]) {
    if (deployment[key] < applied[key]) { applied[key] = deployment[key]; sources[key] = 'deployment' }
  }
  if (backendWindow !== undefined && applied.maxOutputTokens >= backendWindow) {
    applied.maxOutputTokens = backendWindow - 1; sources.maxOutputTokens = 'backend'
  }
  if (backendWindow !== undefined && applied.maxEstimatedInputTokens > backendWindow - applied.maxOutputTokens) {
    applied.maxEstimatedInputTokens = backendWindow - applied.maxOutputTokens; sources.maxEstimatedInputTokens = 'backend'
  }
  return { overlay: structuredClone(overlay), sha256: createHash('sha256').update(JSON.stringify(overlay)).digest('hex'), applied, backendWindow: backendWindow ?? 'unknown', sources }
}

/** Reject before provider dispatch without rewriting frozen history or storing prompt contents.
 * @param request Complete streaming envelope.
 * @param snapshot Current resolved admission limits.
 * @returns Normally for accepted input; throws a content-free diagnostic otherwise.
 */
export function admitRequest(request: GenerateOptions, snapshot: ContextPolicySnapshot): void {
  const output = request.maxTokens
  if (!Number.isSafeInteger(output) || output === undefined || output < 1 || output > snapshot.applied.maxOutputTokens) throw new LlmError('Context policy requires an explicit output limit within the active profile', 'INVALID_REQUEST')
  if (request.messages.some(message => message.content.some(block => !['text', 'reasoning', 'tool-call', 'tool-addition', 'tool-removal'].includes(block.type)))) throw new LlmError('Context policy cannot establish token cost for this media', 'INVALID_REQUEST')
  const envelope = JSON.stringify({
    system: request.system, messages: request.messages, tools: request.tools, toolHistory: request.toolHistory,
  })
  if (Buffer.byteLength(envelope, 'utf8') > snapshot.applied.maxInputBytes) throw new LlmError('Context input exceeds the serialized envelope byte limit', 'INVALID_REQUEST')
  const estimated = estimateContent([{ type: 'text', text: envelope }])
  const budget = snapshot.backendWindow === 'unknown' ? snapshot.applied.maxEstimatedInputTokens
    : Math.min(snapshot.applied.maxEstimatedInputTokens, snapshot.backendWindow - output)
  if (estimated > budget) throw new LlmError('Context input exceeds the estimated token budget', 'INVALID_REQUEST')
}
