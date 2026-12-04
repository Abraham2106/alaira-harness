import { Buffer } from 'node:buffer'
import { isRecord } from '../../tasks/canonical.ts'
import type { ModelTokenCost } from '../../tasks/ports.ts'

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions'
const TIMEOUT_MS = 120_000
const MAX_RESPONSE_BYTES = 256 * 1024
const MAX_REQUEST_BYTES = 512 * 1024

export interface OpenRouterRequest {
  readonly model: string
  readonly messages: readonly { readonly role: 'system' | 'user', readonly content: string }[]
  readonly maxTokens: number
  readonly apiKey: string
  readonly signal: AbortSignal
  readonly responseFormat?: Readonly<Record<string, unknown>>
}

export interface OpenRouterCompletion {
  readonly text: string
  readonly finishReason: string
  readonly cost: ModelTokenCost
  readonly usage?: { readonly inputTokens: number, readonly outputTokens: number }
  readonly billedUsd?: number
  readonly reportedModel?: string
  readonly provider?: string
}

type ErrorCode = 'BUDGET' | 'RATE_LIMIT' | 'HTTP' | 'TRANSPORT' | 'CANCELLED' | 'INVALID_RESPONSE' | 'INVALID_REQUEST'
const unobserved = (): ModelTokenCost => ({ unit: 'tokens', total: 0, modelCalls: 1, complete: false })
const notSent = (): ModelTokenCost => ({ unit: 'tokens', total: 0, modelCalls: 0, complete: true })

/** Sanitized error: response bodies, credentials and underlying transport messages are never included. */
export class OpenRouterCompletionError extends Error {
  readonly code: ErrorCode
  readonly cost: ModelTokenCost
  declare readonly billedUsd?: number
  declare readonly retryAfterMs?: number

  constructor(message: string, code: ErrorCode, cost: ModelTokenCost,
    options: { readonly billedUsd?: number, readonly retryAfterMs?: number } = {}) {
    super(message)
    this.name = 'OpenRouterCompletionError'
    this.code = code
    this.cost = cost
    if (options.billedUsd !== undefined) this.billedUsd = options.billedUsd
    if (options.retryAfterMs !== undefined) this.retryAfterMs = options.retryAfterMs
  }
}

function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function requestFits(value: unknown): boolean {
  let remaining = MAX_REQUEST_BYTES
  const parents = new Set<object>()
  function stringFits(value: string): boolean {
    remaining -= 2 // JSON quotes
    for (const char of value) {
      const code = char.codePointAt(0)!
      if (code === 34 || code === 92 || [8, 9, 10, 12, 13].includes(code)) remaining -= 2
      else if (code < 32 || (code >= 0xd800 && code <= 0xdfff)) remaining -= 6
      else if (code < 0x80) remaining--
      else if (code < 0x800) remaining -= 2
      else if (code < 0x10000) remaining -= 3
      else remaining -= 4
      if (remaining < 0) return false
    }
    return remaining >= 0
  }
  function visit(item: unknown, depth: number): boolean {
    if (depth > 64 || remaining < 0) return false
    if (typeof item === 'string') return stringFits(item)
    else if (item === null) remaining -= 4
    else if (typeof item === 'boolean') remaining -= item ? 4 : 5
    else if (typeof item === 'number') remaining -= Number.isFinite(item) ? String(item).length : 4
    else if (typeof item === 'object') {
      if (parents.has(item)) return false
      parents.add(item)
      remaining -= 2
      if (Array.isArray(item)) {
        for (const entry of item) { remaining--; if (!visit(entry, depth + 1)) return false }
      } else {
        if (Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null) return false
        for (const key in item) {
          if (!Object.hasOwn(item, key)) continue
          remaining -= 2 // comma and colon
          if (!stringFits(key) || !visit((item as Record<string, unknown>)[key], depth + 1)) return false
        }
      }
      parents.delete(item)
    } else return false
    return remaining >= 0
  }
  return visit(value, 0)
}

async function readBounded(response: Response, signal: AbortSignal): Promise<unknown> {
  const reader = response.body?.getReader()
  if (!reader) throw new OpenRouterCompletionError('OpenRouter response body is missing', 'INVALID_RESPONSE', unobserved())
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > MAX_RESPONSE_BYTES) {
        throw new OpenRouterCompletionError('OpenRouter response exceeds its size limit', 'INVALID_RESPONSE', unobserved())
      }
      chunks.push(value)
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown }
    catch { throw new OpenRouterCompletionError('OpenRouter response is not JSON', 'INVALID_RESPONSE', unobserved()) }
  } catch (error) {
    if (error instanceof OpenRouterCompletionError) throw error
    if (signal.aborted) throw new OpenRouterCompletionError('OpenRouter request cancelled', 'CANCELLED', unobserved())
    throw new OpenRouterCompletionError('OpenRouter response could not be read', 'TRANSPORT', unobserved())
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

/** One deterministic request. Retries and budget policy are owned by the caller. */
export async function completeOpenRouter(input: OpenRouterRequest): Promise<OpenRouterCompletion> {
  let valid: boolean
  try {
    valid = Number.isSafeInteger(input.maxTokens) && input.maxTokens >= 1 && input.maxTokens <= 1_000_000 &&
      typeof input.model === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/.test(input.model) &&
      typeof input.apiKey === 'string' && Boolean(input.apiKey.trim()) && Array.isArray(input.messages) &&
      input.messages.length > 0 && input.messages.every(message =>
        (message.role === 'system' || message.role === 'user') && typeof message.content === 'string')
  } catch { valid = false }
  if (!valid) {
    throw new OpenRouterCompletionError('Invalid OpenRouter request', 'INVALID_REQUEST', notSent())
  }
  if (input.signal.aborted) throw new OpenRouterCompletionError('OpenRouter request cancelled', 'CANCELLED', notSent())
  let body: string
  try {
    if (!requestFits({ messages: input.messages, responseFormat: input.responseFormat ?? null })) {
      throw new Error('invalid request data')
    }
    body = JSON.stringify({
      model: input.model, messages: input.messages, temperature: 0, stream: false,
      usage: { include: true }, max_tokens: input.maxTokens,
      ...(input.responseFormat === undefined ? {} : { response_format: input.responseFormat }),
    })
  } catch {
    throw new OpenRouterCompletionError('OpenRouter request exceeds its size limit or is invalid', 'INVALID_REQUEST', notSent())
  }
  if (Buffer.byteLength(body, 'utf8') > MAX_REQUEST_BYTES) {
    throw new OpenRouterCompletionError('OpenRouter request exceeds its size limit', 'INVALID_REQUEST', notSent())
  }
  let response: Response
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST', redirect: 'error', signal: AbortSignal.any([input.signal, AbortSignal.timeout(TIMEOUT_MS)]),
      headers: { authorization: 'Bearer ' + input.apiKey, 'content-type': 'application/json' }, body,
    })
  } catch {
    if (input.signal.aborted) throw new OpenRouterCompletionError('OpenRouter request cancelled', 'CANCELLED', unobserved())
    throw new OpenRouterCompletionError('OpenRouter request failed', 'TRANSPORT', unobserved())
  }
  if (!response.ok) {
    const retry = response.headers.get('retry-after')
    const numericRetry = retry !== null && /^\d+$/.test(retry)
    const numericSeconds = numericRetry ? Number(retry) : undefined
    const seconds = numericSeconds !== undefined && Number.isSafeInteger(numericSeconds) &&
      numericSeconds <= Number.MAX_SAFE_INTEGER / 1000 ? numericSeconds : undefined
    const parsedDate = retry !== null && !numericRetry ? Date.parse(retry) : Number.NaN
    const retryAfterMs = seconds !== undefined ? seconds * 1000 :
      Number.isFinite(parsedDate) ? Math.max(0, parsedDate - Date.now()) : undefined
    await response.body?.cancel().catch(() => {})
    const code = response.status === 402 ? 'BUDGET' : response.status === 429 ? 'RATE_LIMIT' : 'HTTP'
    throw new OpenRouterCompletionError('OpenRouter HTTP ' + response.status, code, unobserved(),
      retryAfterMs === undefined ? {} : { retryAfterMs })
  }

  const reply = await readBounded(response, input.signal)
  const rawUsage = isRecord(reply) && isRecord(reply.usage) ? reply.usage : undefined
  const usage = rawUsage && natural(rawUsage.prompt_tokens) && natural(rawUsage.completion_tokens) &&
    Number.isSafeInteger(rawUsage.prompt_tokens + rawUsage.completion_tokens)
    ? { inputTokens: rawUsage.prompt_tokens, outputTokens: rawUsage.completion_tokens } : undefined
  const partialTokens = (natural(rawUsage?.prompt_tokens) ? rawUsage.prompt_tokens : 0) +
    (natural(rawUsage?.completion_tokens) ? rawUsage.completion_tokens : 0)
  const cost: ModelTokenCost = { unit: 'tokens', total: Number.isSafeInteger(partialTokens) ? partialTokens : 0,
    modelCalls: 1, complete: usage !== undefined }
  const rawBilled = rawUsage?.cost
  if (rawBilled !== undefined && rawBilled !== null &&
      (typeof rawBilled !== 'number' || !Number.isFinite(rawBilled) || rawBilled < 0)) {
    throw new OpenRouterCompletionError('OpenRouter returned invalid billing', 'INVALID_RESPONSE', cost)
  }
  const billedUsd = typeof rawBilled === 'number' ? rawBilled : undefined
  const choices = isRecord(reply) && Array.isArray(reply.choices) ? reply.choices : undefined
  const choice = choices?.length === 1 ? choices[0] : undefined
  if (!isRecord(choice) || !isRecord(choice.message) || typeof choice.message.content !== 'string' ||
      typeof choice.finish_reason !== 'string') {
    throw new OpenRouterCompletionError('OpenRouter returned an invalid completion', 'INVALID_RESPONSE', cost,
      billedUsd === undefined ? {} : { billedUsd })
  }
  return { text: choice.message.content, finishReason: choice.finish_reason, cost,
    ...(usage === undefined ? {} : { usage }), ...(billedUsd === undefined ? {} : { billedUsd }),
    ...(isRecord(reply) && typeof reply.model === 'string' ? { reportedModel: reply.model } : {}),
    ...(isRecord(reply) && typeof reply.provider === 'string' ? { provider: reply.provider } : {}) }
}
