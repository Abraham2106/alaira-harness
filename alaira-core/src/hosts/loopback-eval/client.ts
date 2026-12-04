import type { ModelTokenCost } from '../../tasks/ports.ts'
import { isRecord } from '../../tasks/canonical.ts'

export function loopbackBaseUrl(value: string): string {
  if (!/^http:\/\/(?:127\.0\.0\.1|\[::1\]):[1-9][0-9]{0,4}$/.test(value)) {
    throw new Error('Expected an explicit HTTP loopback address and port')
  }
  const url = new URL(value)
  // URL normalizes the default HTTP port to the empty string.
  if (!url.port && !value.endsWith(':80')) throw new Error('Invalid loopback port')
  return value
}

async function readResponse(response: Response, maximum: number): Promise<unknown> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Loopback response body is missing')
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maximum) throw new Error('Loopback response exceeds its byte limit')
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export interface Completion {
  readonly content: string
  readonly finishReason: string
  readonly cost: ModelTokenCost
  readonly usage?: { readonly inputTokens: number; readonly outputTokens: number }
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export async function completeLoopback(
  baseUrl: string, body: Readonly<Record<string, unknown>>, signal: AbortSignal, maximum = 256 * 1024,
): Promise<Completion> {
  const endpoint = loopbackBaseUrl(baseUrl) + '/v1/chat/completions'
  const response = await fetch(endpoint, {
    method: 'POST', redirect: 'error', signal,
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Loopback completion HTTP ' + response.status)
  }
  const reply = await readResponse(response, maximum)
  const choice = isRecord(reply) && Array.isArray(reply.choices) && reply.choices.length === 1
    ? reply.choices[0] as unknown : null
  if (!isRecord(reply) || !isRecord(choice) || !isRecord(choice.message) ||
      typeof choice.message.content !== 'string' || typeof choice.finish_reason !== 'string') {
    throw new Error('Malformed loopback completion')
  }
  const observed = reply.usage
  const usage = isRecord(observed) && count(observed.prompt_tokens) && count(observed.completion_tokens) &&
    Number.isSafeInteger(observed.prompt_tokens + observed.completion_tokens)
    ? { inputTokens: observed.prompt_tokens, outputTokens: observed.completion_tokens } : undefined
  return {
    content: choice.message.content,
    finishReason: choice.finish_reason,
    cost: { unit: 'tokens', total: usage ? usage.inputTokens + usage.outputTokens : 0, modelCalls: 1, complete: usage !== undefined },
    ...(usage ? { usage } : {}),
  }
}
