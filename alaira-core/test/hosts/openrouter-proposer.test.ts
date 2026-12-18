import { describe, expect, it } from '../harness.ts'
import { OpenRouterDraftError, requestDraft } from '../../src/hosts/openrouter-proposer/client.ts'

const input = (overrides: Partial<Parameters<typeof requestDraft>[0]> = {}) => ({
  model: 'provider/model',
  prompt: 'Draft a concise answer.',
  apiKey: 'secret-test-key',
  signal: new AbortController().signal,
  maxTokens: 96,
  ...overrides,
})

const usage = { prompt_tokens: 17, completion_tokens: 8 }
const completion = (overrides: Record<string, unknown> = {}) => ({
  choices: [{ message: { role: 'assistant', content: 'draft text' }, finish_reason: 'stop' }],
  usage,
  ...overrides,
})

async function withFetch<T>(mock: typeof fetch, body: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch
  globalThis.fetch = mock
  try { return await body() }
  finally { globalThis.fetch = original }
}

function draftError(error: unknown): OpenRouterDraftError {
  expect(error).toBeInstanceOf(OpenRouterDraftError)
  return error as OpenRouterDraftError
}

describe('OpenRouter draft client', () => {
  it('sends a deterministic non-streaming request to the fixed HTTPS endpoint', async () => {
    let requestUrl = ''
    let requestInit: RequestInit | undefined
    let timeoutMs = 0
    const originalTimeout = AbortSignal.timeout
    AbortSignal.timeout = ((milliseconds: number) => {
      timeoutMs = milliseconds
      return originalTimeout(milliseconds)
    }) as typeof AbortSignal.timeout
    try {
      const result = await withFetch((async (inputUrl, init) => {
        requestUrl = String(inputUrl)
        requestInit = init
        return new Response(JSON.stringify(completion({ model: 'provider/reported' })), { status: 200 })
      }) as typeof fetch, () => requestDraft(input()))

      expect(requestUrl).toBe('https://openrouter.ai/api/v1/chat/completions')
      expect(requestInit?.method).toBe('POST')
      expect(requestInit?.redirect).toBe('error')
      expect((requestInit?.headers as Record<string, string>).authorization).toBe('Bearer secret-test-key')
      expect(requestInit?.signal).toBeInstanceOf(AbortSignal)
      expect(timeoutMs).toBe(120_000)
      expect(JSON.parse(String(requestInit?.body))).toEqual({
        model: 'provider/model',
        messages: [{ role: 'user', content: 'Draft a concise answer.' }],
        temperature: 0,
        max_tokens: 96,
        stream: false,
      })
      expect(result).toEqual({ text: 'draft text', inputTokens: 17, outputTokens: 8, reportedModel: 'provider/reported', rateLimitedAttempts: 0 })
    } finally {
      AbortSignal.timeout = originalTimeout
    }
  })

  it('rejects non-2xx responses without exposing credentials or response text', async () => {
    const key = 'secret-from-caller'
    const bodyText = 'provider echoed the private response body'
    const error = await withFetch((async () => new Response(bodyText, { status: 401 })) as typeof fetch,
      () => requestDraft(input({ apiKey: key })).then(() => { throw new Error('expected request rejection') }, caught => caught))
    const failure = draftError(error)
    expect(failure.message).toBe('OpenRouter HTTP 401')
    expect(failure.message).not.toContain(key)
    expect(failure.message).not.toContain(bodyText)
    expect(failure.cost).toEqual({ unit: 'tokens', total: 0, modelCalls: 1, complete: false })
  })

  it('attaches observed usage when a response is incomplete', async () => {
    const error = await withFetch((async () => new Response(JSON.stringify(completion({
      choices: [{ message: { role: 'assistant', content: 'partial' }, finish_reason: 'length' }],
    })), { status: 200 })) as typeof fetch,
    () => requestDraft(input()).then(() => { throw new Error('expected truncated response') }, caught => caught))
    const failure = draftError(error)
    expect(failure.message).toBe('OpenRouter response did not finish normally')
    expect(failure.cost).toEqual({ unit: 'tokens', total: 25, modelCalls: 1, complete: true })
  })

  it('rejects multiple choices and preserves usage observed in the malformed response', async () => {
    const error = await withFetch((async () => new Response(JSON.stringify(completion({
      choices: [completion().choices[0], completion().choices[0]],
    })), { status: 200 })) as typeof fetch,
    () => requestDraft(input()).then(() => { throw new Error('expected malformed response') }, caught => caught))
    const failure = draftError(error)
    expect(failure.message).toBe('OpenRouter response has an invalid completion schema')
    expect(failure.cost.total).toBe(25)
    expect(failure.cost.complete).toBe(true)
  })

  it('rejects invalid usage counts and over-limit response bodies safely', async () => {
    const badUsage = await withFetch((async () => new Response(JSON.stringify(completion({
      usage: { prompt_tokens: -1, completion_tokens: 2 },
    })), { status: 200 })) as typeof fetch,
    () => requestDraft(input()).then(() => { throw new Error('expected invalid usage') }, caught => caught))
    expect(draftError(badUsage).cost).toEqual({ unit: 'tokens', total: 0, modelCalls: 1, complete: false })

    const bodyText = 'x'.repeat(256 * 1024 + 1)
    const tooLarge = await withFetch((async () => new Response(bodyText, { status: 200 })) as typeof fetch,
      () => requestDraft(input()).then(() => { throw new Error('expected body limit') }, caught => caught))
    const failure = draftError(tooLarge)
    expect(failure.message).toBe('OpenRouter response exceeds its byte limit')
    expect(failure.message).not.toContain(bodyText)
  })

  it('sanitizes transport failures and reports an observed call lower bound', async () => {
    const secret = 'do-not-echo-api-key'
    const body = 'private request body'
    const error = await withFetch((async () => { throw new Error(`${secret} ${body}`) }) as typeof fetch,
      () => requestDraft(input({ apiKey: secret, prompt: body })).then(() => { throw new Error('expected transport failure') }, caught => caught))
    const failure = draftError(error)
    expect(failure.message).toBe('OpenRouter request failed')
    expect(failure.message).not.toContain(secret)
    expect(failure.message).not.toContain(body)
    expect(failure.cost).toEqual({ unit: 'tokens', total: 0, modelCalls: 1, complete: false })
  })
  describe('HTTP 429 (MOCK responses)', () => {
    const limited = (retryAfter?: string) => new Response('{"error":{"code":429}}', {
      status: 429, ...(retryAfter === undefined ? {} : { headers: { 'retry-after': retryAfter } }),
    })
    const scripted = (responses: (() => Response)[]) => {
      const bodies: string[] = []
      const mock = (async (_url: unknown, init?: RequestInit) => {
        bodies.push(String(init?.body))
        return (responses[bodies.length - 1] ?? (() => new Response(JSON.stringify(completion()), { status: 200 })))()
      }) as typeof fetch
      return { bodies, mock }
    }
    const recorder = () => {
      const waits: number[] = []
      return { waits, sleep: async (ms: number) => { waits.push(ms) } }
    }

    it('honours Retry-After, resends the same request and counts each 429 as a call without tokens', async () => {
      const { bodies, mock } = scripted([() => limited('3')])
      const { waits, sleep } = recorder()
      const result = await withFetch(mock, () => requestDraft(input({ sleep })))
      expect(waits).toEqual([3_000])
      expect(bodies.length).toBe(2)
      expect(bodies[0]).toBe(bodies[1])
      expect(result.rateLimitedAttempts).toBe(1)
      expect(result.inputTokens + result.outputTokens).toBe(25)
    })

    it('gives up after two retries with the fallback backoff; the error counts every attempt', async () => {
      const { bodies, mock } = scripted([() => limited(), () => limited(), () => limited()])
      const { waits, sleep } = recorder()
      const failure = draftError(await withFetch(mock, () => requestDraft(input({ sleep })).then(() => { throw new Error('expected 429') }, caught => caught)))
      expect(failure.message).toBe('OpenRouter HTTP 429')
      expect(failure.cost).toEqual({ unit: 'tokens', total: 0, modelCalls: 3, complete: false })
      expect(waits).toEqual([5_000, 10_000])
      expect(bodies.length).toBe(3)
    })

    it('does not retry early when Retry-After exceeds the 60 s cap', async () => {
      const { bodies, mock } = scripted([() => limited('61')])
      const { waits, sleep } = recorder()
      const failure = draftError(await withFetch(mock, () => requestDraft(input({ sleep })).then(() => { throw new Error('expected 429') }, caught => caught)))
      expect(failure.cost).toEqual({ unit: 'tokens', total: 0, modelCalls: 1, complete: false })
      expect(waits).toEqual([])
      expect(bodies.length).toBe(1)
    })

    it('accepts a wait at the cap and reads HTTP-date Retry-After', async () => {
      const date = new Date(Date.now() + 60_000).toUTCString()
      const { mock } = scripted([() => limited('60'), () => limited(date)])
      const { waits, sleep } = recorder()
      const result = await withFetch(mock, () => requestDraft(input({ sleep })))
      expect(result.rateLimitedAttempts).toBe(2)
      expect(waits[0]).toBe(60_000)
      expect(waits[1]! > 50_000 && waits[1]! <= 60_000).toBe(true)
    })

    it('stops when the proposer is cancelled during the wait', async () => {
      const controller = new AbortController()
      const { bodies, mock } = scripted([() => limited('1')])
      const failure = draftError(await withFetch(mock, () => requestDraft(input({
        signal: controller.signal, sleep: async () => { controller.abort() },
      })).then(() => { throw new Error('expected cancel') }, caught => caught)))
      expect(failure.message).toBe('OpenRouter request was cancelled')
      expect(failure.cost.modelCalls).toBe(1)
      expect(bodies.length).toBe(1)
    })
  })
})
