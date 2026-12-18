import { Buffer } from 'node:buffer'
import { setTimeout as delay } from 'node:timers/promises'

const ENDPOINT = 'https://openrouter.ai/api/v1'
const REQUEST_TIMEOUT_MS = 120_000
const MAX_RESPONSE_BYTES = 256 * 1024
/** A 429 is resent at most this many times. Each attempt is one model call that generated nothing. */
const MAX_RATE_LIMIT_RETRIES = 2
/** A longer Retry-After is honoured by failing now rather than retrying early. */
const MAX_RATE_LIMIT_WAIT_MS = 60_000
/** Without Retry-After: 5 s, then 10 s. */
const FALLBACK_WAIT_MS = 5_000

export interface DraftRequest {
  readonly model: string
  readonly prompt: string
  readonly apiKey: string
  readonly endpoint?: string
  readonly signal: AbortSignal
  readonly maxTokens: number
  readonly temperature?: number
  readonly seed?: number
  /** Replaces the abortable timer used between 429 retries (tests). */
  readonly sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}

export interface DraftResponse {
  readonly text: string
  readonly inputTokens: number
  readonly outputTokens: number
  readonly reportedModel?: string
  /** HTTP 429 responses retried before this draft; each was a model call without tokens. */
  readonly rateLimitedAttempts: number
}

export interface ObservedCost {
  readonly unit: 'tokens'
  readonly total: number
  readonly modelCalls: number
  readonly complete: boolean
}

/** Sanitized failure from one OpenRouter draft request; its cost is the observed lower bound. */
export class OpenRouterDraftError extends Error {
  readonly cost: ObservedCost

  constructor(message: string, cost: ObservedCost = { unit: 'tokens', total: 0, modelCalls: 1, complete: false }) {
    super(message)
    this.name = 'OpenRouterDraftError'
    this.cost = cost
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isTokenCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function observedUsage(value: unknown): { readonly inputTokens: number; readonly outputTokens: number } | undefined {
  if (!isRecord(value) || !isTokenCount(value.prompt_tokens) || !isTokenCount(value.completion_tokens)) return undefined
  if (!Number.isSafeInteger(value.prompt_tokens + value.completion_tokens)) return undefined
  return { inputTokens: value.prompt_tokens, outputTokens: value.completion_tokens }
}

function costForSingleUsage(usage: { readonly inputTokens: number; readonly outputTokens: number } | undefined): ObservedCost {
  return usage === undefined
    ? { unit: 'tokens', total: 0, modelCalls: 1, complete: false }
    : { unit: 'tokens', total: usage.inputTokens + usage.outputTokens, modelCalls: 1, complete: true }
}

/** Delta-seconds or HTTP-date Retry-After, in milliseconds. */
export function retryAfterMs(header: string | null, now = Date.now()): number | undefined {
  if (header === null) return undefined
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now
  return Number.isSafeInteger(Math.ceil(ms)) && ms >= 0 ? Math.ceil(ms) : undefined
}

async function readBoundedJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader()
  if (!reader) throw new OpenRouterDraftError('OpenRouter response body is missing')
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_RESPONSE_BYTES) throw new OpenRouterDraftError('OpenRouter response exceeds its byte limit')
      chunks.push(value)
    }
  } catch (error) {
    if (error instanceof OpenRouterDraftError) throw error
    throw new OpenRouterDraftError('OpenRouter response could not be read')
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    throw new OpenRouterDraftError('OpenRouter response is not valid JSON')
  }
}

/** Request one non-streaming, deterministic draft. The endpoint is an OpenAI-compatible base URL. */
export async function requestDraft(input: DraftRequest): Promise<DraftResponse> {
  if (!Number.isSafeInteger(input.maxTokens) || input.maxTokens < 1) {
    throw new OpenRouterDraftError('OpenRouter request has invalid token limit', { unit: 'tokens', total: 0, modelCalls: 0, complete: true })
  }
  if (input.signal.aborted) {
    throw new OpenRouterDraftError('OpenRouter request was cancelled', { unit: 'tokens', total: 0, modelCalls: 0, complete: true })
  }

  for (let retries = 0; ; retries++) {
    const failed: ObservedCost = { unit: 'tokens', total: 0, modelCalls: retries + 1, complete: false }
    const response = await send(input, failed)
    if (response.status !== 429) return { ...await finish(response, failed), rateLimitedAttempts: retries }
    const header = retryAfterMs(response.headers.get('retry-after'))
    await response.body?.cancel().catch(() => {})
    const wait = header ?? FALLBACK_WAIT_MS * 2 ** retries
    if (retries >= MAX_RATE_LIMIT_RETRIES || wait > MAX_RATE_LIMIT_WAIT_MS) throw new OpenRouterDraftError('OpenRouter HTTP 429', failed)
    try { await (input.sleep ?? ((ms, signal) => delay(ms, undefined, { signal })))(wait, input.signal) }
    catch { throw new OpenRouterDraftError('OpenRouter request was cancelled', failed) }
    if (input.signal.aborted) throw new OpenRouterDraftError('OpenRouter request was cancelled', failed)
  }
}

async function send(input: DraftRequest, failed: ObservedCost): Promise<Response> {
  const signal = AbortSignal.any([input.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
  try {
    return await fetch((input.endpoint ?? ENDPOINT).replace(/\/$/, '') + '/chat/completions', {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: {
        authorization: `Bearer ${input.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: input.model,
        messages: [{ role: 'user', content: input.prompt }],
        temperature: input.temperature ?? 0,
        ...(input.seed === undefined ? {} : { seed: input.seed }),
        max_tokens: input.maxTokens,
        stream: false,
      }),
    })
  } catch {
    throw new OpenRouterDraftError('OpenRouter request failed', failed)
  }
}

/** Earlier 429 attempts add model calls but no tokens to every cost below. */
async function finish(response: Response, failed: ObservedCost): Promise<Omit<DraftResponse, 'rateLimitedAttempts'>> {
  const earlier = failed.modelCalls - 1
  const costForUsage = (usage: { readonly inputTokens: number; readonly outputTokens: number } | undefined): ObservedCost => {
    const cost = costForSingleUsage(usage)
    return { ...cost, modelCalls: cost.modelCalls + earlier }
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw new OpenRouterDraftError(`OpenRouter HTTP ${response.status}`, failed)
  }

  let reply: unknown
  try { reply = await readBoundedJson(response) }
  catch (error) {
    if (error instanceof OpenRouterDraftError) throw new OpenRouterDraftError(error.message, failed)
    throw error
  }
  const usage = isRecord(reply) ? observedUsage(reply.usage) : undefined
  const choices = isRecord(reply) && Array.isArray(reply.choices) ? reply.choices : undefined
  const choice = choices?.length === 1 ? choices[0] : undefined
  if (!isRecord(choice) || !isRecord(choice.message) || typeof choice.message.content !== 'string'
      || typeof choice.finish_reason !== 'string') {
    throw new OpenRouterDraftError('OpenRouter response has an invalid completion schema', costForUsage(usage))
  }
  if (choice.finish_reason !== 'stop') {
    throw new OpenRouterDraftError('OpenRouter response did not finish normally', costForUsage(usage))
  }
  if (usage === undefined) {
    throw new OpenRouterDraftError('OpenRouter response is missing valid usage', costForUsage(undefined))
  }
  return { text: choice.message.content, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens,
    ...(isRecord(reply) && typeof reply.model === 'string' ? { reportedModel: reply.model } : {}) }
}
