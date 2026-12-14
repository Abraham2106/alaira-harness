import { Buffer } from 'node:buffer'

const ENDPOINT = 'https://openrouter.ai/api/v1'
const REQUEST_TIMEOUT_MS = 120_000
const MAX_RESPONSE_BYTES = 256 * 1024

export interface DraftRequest {
  readonly model: string
  readonly prompt: string
  readonly apiKey: string
  readonly endpoint?: string
  readonly signal: AbortSignal
  readonly maxTokens: number
  readonly temperature?: number
  readonly seed?: number
}

export interface DraftResponse {
  readonly text: string
  readonly inputTokens: number
  readonly outputTokens: number
  readonly reportedModel?: string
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

function costForUsage(usage: { readonly inputTokens: number; readonly outputTokens: number } | undefined): ObservedCost {
  return usage === undefined
    ? { unit: 'tokens', total: 0, modelCalls: 1, complete: false }
    : { unit: 'tokens', total: usage.inputTokens + usage.outputTokens, modelCalls: 1, complete: true }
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

  const signal = AbortSignal.any([input.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
  let response: Response
  try {
    response = await fetch((input.endpoint ?? ENDPOINT).replace(/\/$/, '') + '/chat/completions', {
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
    throw new OpenRouterDraftError('OpenRouter request failed')
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw new OpenRouterDraftError(`OpenRouter HTTP ${response.status}`)
  }

  const reply = await readBoundedJson(response)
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
