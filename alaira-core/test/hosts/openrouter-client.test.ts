import assert from 'node:assert/strict'
import { test } from 'node:test'
import { completeOpenRouter, OpenRouterCompletionError } from '../../src/hosts/openrouter/client.ts'

const endpoint = 'https://openrouter.ai/api/v1/chat/completions'
const apiKey = 'openrouter-test-secret'
const input = (overrides: Partial<Parameters<typeof completeOpenRouter>[0]> = {}) => ({
  model: 'provider/model',
  messages: [
    { role: 'system' as const, content: 'Follow the contract.' },
    { role: 'user' as const, content: 'Return the result.' },
  ],
  maxTokens: 64,
  apiKey,
  signal: new AbortController().signal,
  ...overrides,
})

const completion = (overrides: Record<string, unknown> = {}) => ({
  id: 'completion-fixture',
  model: 'provider/reported-model',
  provider: 'fixture-provider',
  choices: [{ message: { role: 'assistant', content: 'result text' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 17, completion_tokens: 8, cost: 0.00125 },
  ...overrides,
})

async function withFetch<T>(mock: typeof fetch, body: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch
  globalThis.fetch = mock
  try { return await body() }
  finally { globalThis.fetch = original }
}

async function captureError(body: () => Promise<unknown>): Promise<OpenRouterCompletionError> {
  let caught: unknown
  try { await body() } catch (error) { caught = error }
  assert.ok(caught instanceof OpenRouterCompletionError)
  return caught
}

test('sends deterministic chat completions to the fixed endpoint and returns normalized usage and cost', async () => {
  let requestUrl = ''
  let requestInit: RequestInit | undefined
  const responseFormat = { type: 'json_object' }
  const result = await withFetch((async (url, init) => {
    requestUrl = String(url)
    requestInit = init
    return new Response(JSON.stringify(completion()), { status: 200 })
  }) as typeof fetch, () => completeOpenRouter(input({ responseFormat })))

  assert.equal(requestUrl, endpoint)
  assert.equal(requestInit?.method, 'POST')
  assert.equal(requestInit?.redirect, 'error')
  assert.equal((requestInit?.headers as Record<string, string>).authorization, 'Bearer ' + apiKey)
  assert.equal((requestInit?.headers as Record<string, string>)['content-type'], 'application/json')
  assert.ok(requestInit?.signal instanceof AbortSignal)
  assert.deepEqual(JSON.parse(String(requestInit?.body)), {
    model: 'provider/model',
    messages: [
      { role: 'system', content: 'Follow the contract.' },
      { role: 'user', content: 'Return the result.' },
    ],
    temperature: 0,
    stream: false,
    usage: { include: true },
    max_tokens: 64,
    response_format: responseFormat,
  })
  assert.deepEqual(result, {
    text: 'result text', finishReason: 'stop',
    cost: { unit: 'tokens', total: 25, modelCalls: 1, complete: true },
    usage: { inputTokens: 17, outputTokens: 8 },
    billedUsd: 0.00125, reportedModel: 'provider/reported-model', provider: 'fixture-provider',
  })
})

test('returns a length finish reason without converting it to an error', async () => {
  const result = await withFetch((async () => new Response(JSON.stringify(completion({
    choices: [{ message: { role: 'assistant', content: 'partial text' }, finish_reason: 'length' }],
  })), { status: 200 })) as typeof fetch, () => completeOpenRouter(input()))
  assert.equal(result.text, 'partial text')
  assert.equal(result.finishReason, 'length')
  assert.deepEqual(result.usage, { inputTokens: 17, outputTokens: 8 })
})

test('omits billed USD when usage.cost is absent while retaining known token cost', async () => {
  const result = await withFetch((async () => new Response(JSON.stringify(completion({
    usage: { prompt_tokens: 17, completion_tokens: 8 },
  })), { status: 200 })) as typeof fetch, () => completeOpenRouter(input()))
  assert.deepEqual(result.cost, { unit: 'tokens', total: 25, modelCalls: 1, complete: true })
  assert.deepEqual(result.usage, { inputTokens: 17, outputTokens: 8 })
  assert.equal(Object.hasOwn(result, 'billedUsd'), false)
})

test('retains prompt token cost when completion token usage is absent', async () => {
  const promptOnly = await withFetch((async () => new Response(JSON.stringify(completion({
    usage: { prompt_tokens: 17 },
  })), { status: 200 })) as typeof fetch, () => completeOpenRouter(input()))
  assert.deepEqual(promptOnly.cost, { unit: 'tokens', total: 17, modelCalls: 1, complete: false })
  assert.equal(Object.hasOwn(promptOnly, 'usage'), false)
})

test('retains completion token cost when prompt token usage is absent', async () => {
  const completionOnly = await withFetch((async () => new Response(JSON.stringify(completion({
    usage: { completion_tokens: 8 },
  })), { status: 200 })) as typeof fetch, () => completeOpenRouter(input()))
  assert.deepEqual(completionOnly.cost, { unit: 'tokens', total: 8, modelCalls: 1, complete: false })
  assert.equal(Object.hasOwn(completionOnly, 'usage'), false)
})

test('rejects invalid billed USD and preserves observed token cost in the sanitized error', async () => {
  const bodies = [
    JSON.stringify(completion({ usage: { prompt_tokens: 17, completion_tokens: 8, cost: -0.01 } })),
    JSON.stringify(completion()).replace('"cost":0.00125', '"cost":1e999'),
  ]
  for (const body of bodies) {
    const error = await withFetch((async () => new Response(body, { status: 200 })) as typeof fetch,
      () => captureError(() => completeOpenRouter(input())))
    assert.equal(error.cost.total, 25)
    assert.deepEqual(error.cost, { unit: 'tokens', total: 25, modelCalls: 1, complete: true })
    assert.ok(!error.message.includes(apiKey))
    assert.ok(!error.message.includes(body))
  }
})

test('rejects malformed completion schemas without discarding observed token cost or exposing credentials', async () => {
  const privateBody = 'private provider error details'
  const malformed = completion({ choices: [{ message: { content: privateBody } }] })
  const error = await withFetch((async () => new Response(JSON.stringify(malformed), { status: 200 })) as typeof fetch,
    () => captureError(() => completeOpenRouter(input())))
  assert.equal(error.cost.total, 25)
  assert.equal(error.cost.modelCalls, 1)
  assert.ok(!error.message.includes(apiKey))
  assert.ok(!error.message.includes(privateBody))
})

test('preserves valid billed USD when a choice is invalid', async () => {
  const error = await withFetch((async () => new Response(JSON.stringify(completion({
    choices: [{ message: { content: 'untrusted content' } }],
  })), { status: 200 })) as typeof fetch,
  () => captureError(() => completeOpenRouter(input())))
  assert.equal(error.cost.total, 25)
  assert.equal(error.billedUsd, 0.00125)
  assert.ok(!error.message.includes(apiKey))
  assert.ok(!error.message.includes('untrusted content'))
})

test('maps payment required to a sanitized budget error', async () => {
  const privateBody = 'provider says payment denied for ' + apiKey
  const error = await withFetch((async () => new Response(privateBody, { status: 402 })) as typeof fetch,
    () => captureError(() => completeOpenRouter(input())))
  assert.equal(error.code, 'BUDGET')
  assert.ok(!error.message.includes(apiKey))
  assert.ok(!error.message.includes(privateBody))
})

test('maps rate limits and parses a numeric Retry-After value in milliseconds', async () => {
  const error = await withFetch((async () => new Response('private rate-limit body', {
    status: 429, headers: { 'retry-after': '2' },
  })) as typeof fetch, () => captureError(() => completeOpenRouter(input())))
  assert.equal(error.code, 'RATE_LIMIT')
  assert.equal(error.retryAfterMs, 2000)
  assert.ok(!error.message.includes(apiKey))
  assert.ok(!error.message.includes('private rate-limit body'))
})

test('accepts a six-digit Retry-After seconds value', async () => {
  const error = await withFetch((async () => new Response('private rate-limit body', {
    status: 429, headers: { 'retry-after': '100000' },
  })) as typeof fetch, () => captureError(() => completeOpenRouter(input())))
  assert.equal(error.code, 'RATE_LIMIT')
  assert.equal(error.retryAfterMs, 100_000_000)
})

test('converts a future HTTP-date Retry-After to milliseconds', async () => {
  const originalNow = Date.now
  const now = Date.parse('2026-11-26T12:00:00.000Z')
  Date.now = () => now
  try {
    const future = new Date(now + 7000).toUTCString()
    const dated = await withFetch((async () => new Response('private rate-limit body', {
      status: 429, headers: { 'retry-after': future },
    })) as typeof fetch, () => captureError(() => completeOpenRouter(input())))
    assert.equal(dated.code, 'RATE_LIMIT')
    assert.equal(dated.retryAfterMs, 7000)
  } finally { Date.now = originalNow }
})

test('omits retryAfterMs when Retry-After is not a valid date', async () => {
  const error = await withFetch((async () => new Response('private rate-limit body', {
    status: 429, headers: { 'retry-after': 'not-a-date' },
  })) as typeof fetch, () => captureError(() => completeOpenRouter(input())))
  assert.equal(error.code, 'RATE_LIMIT')
  assert.equal(Object.hasOwn(error, 'retryAfterMs'), false)
})

test('rejects responses exceeding 256 KiB without exposing the API key or body', async () => {
  const privateMarker = 'oversized-private-' + apiKey
  const oversizedBody = privateMarker + 'x'.repeat(256 * 1024)
  const error = await withFetch((async () => new Response(oversizedBody, { status: 200 })) as typeof fetch,
    () => captureError(() => completeOpenRouter(input())))
  assert.ok(!error.message.includes(apiKey))
  assert.ok(!error.message.includes(privateMarker))
})

test('does not call fetch for invalid maxTokens or an already-aborted signal', async () => {
  let calls = 0
  const mock = (async () => { calls++; return new Response(JSON.stringify(completion()), { status: 200 }) }) as typeof fetch
  for (const maxTokens of [0, -1, 1.5, Number.POSITIVE_INFINITY]) {
    const error = await withFetch(mock, () => captureError(() => completeOpenRouter(input({ maxTokens }))))
    assert.equal(error.cost.modelCalls, 0)
  }
  const controller = new AbortController()
  controller.abort()
  const aborted = await withFetch(mock, () => captureError(() => completeOpenRouter(input({ signal: controller.signal }))))
  assert.equal(aborted.cost.modelCalls, 0)
  assert.equal(calls, 0)
})

test('rejects an oversized input message before making a provider call', async () => {
  let calls = 0
  const error = await withFetch((async () => {
    calls++
    return new Response(JSON.stringify(completion()), { status: 200 })
  }) as typeof fetch, () => captureError(() => completeOpenRouter(input({
    messages: [{ role: 'user', content: 'x'.repeat(512 * 1024 + 1) }],
  }))))
  assert.equal(calls, 0)
  assert.equal(error.cost.modelCalls, 0)
  assert.ok(!error.message.includes(apiKey))
})

test('rejects control-heavy input before JSON serialization or a provider call', async () => {
  const request = input({ messages: [{ role: 'user', content: '\0'.repeat(100_000) }] })
  const originalStringify = JSON.stringify
  let stringifyCalls = 0
  let fetchCalls = 0
  let error: OpenRouterCompletionError
  JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
    stringifyCalls++
    return originalStringify(...args)
  }) as typeof JSON.stringify
  try {
    error = await withFetch((async () => {
      fetchCalls++
      return new Response(JSON.stringify(completion()), { status: 200 })
    }) as typeof fetch, () => captureError(() => completeOpenRouter(request)))
  } finally { JSON.stringify = originalStringify }
  assert.equal(stringifyCalls, 0)
  assert.equal(fetchCalls, 0)
  assert.equal(error!.cost.modelCalls, 0)
  assert.ok(!error!.message.includes(apiKey))
})

test('rejects circular and oversized responseFormat values before making a provider call', async () => {
  let calls = 0
  const mock = (async () => {
    calls++
    return new Response(JSON.stringify(completion()), { status: 200 })
  }) as typeof fetch
  const circular: Record<string, unknown> = { type: 'json_schema' }
  circular.self = circular
  const circularError = await withFetch(mock, () => captureError(() => completeOpenRouter(input({
    responseFormat: circular,
  }))))
  assert.equal(circularError.cost.modelCalls, 0)
  assert.ok(!circularError.message.includes(apiKey))

  const largeText = 'x'.repeat(512 * 1024 + 1)
  const oversizedError = await withFetch(mock, () => captureError(() => completeOpenRouter(input({
    responseFormat: { type: 'json_schema', json_schema: { name: 'large', schema: { description: largeText } } },
  }))))
  assert.equal(oversizedError.cost.modelCalls, 0)
  assert.ok(!oversizedError.message.includes(apiKey))
  assert.ok(!oversizedError.message.includes(largeText))
  assert.equal(calls, 0)
})

test('sanitizes an enumerable responseFormat getter that throws', async () => {
  let calls = 0
  const secretFailure = 'getter leaked ' + apiKey
  const responseFormat = Object.defineProperty({ type: 'json_schema' }, 'schema', {
    enumerable: true,
    get() { throw new Error(secretFailure) },
  })
  const error = await withFetch((async () => {
    calls++
    return new Response(JSON.stringify(completion()), { status: 200 })
  }) as typeof fetch, () => captureError(() => completeOpenRouter(input({ responseFormat }))))
  assert.equal(error.cost.modelCalls, 0)
  assert.ok(!error.message.includes(apiKey))
  assert.equal(calls, 0)
})

test('sanitizes a responseFormat proxy whose getPrototypeOf trap throws', async () => {
  let calls = 0
  const secretFailure = 'proxy leaked ' + apiKey
  const responseFormat = new Proxy({ type: 'json_schema' }, {
    getPrototypeOf() { throw new Error(secretFailure) },
  })
  const error = await withFetch((async () => {
    calls++
    return new Response(JSON.stringify(completion()), { status: 200 })
  }) as typeof fetch, () => captureError(() => completeOpenRouter(input({ responseFormat }))))
  assert.equal(error.cost.modelCalls, 0)
  assert.ok(!error.message.includes(apiKey))
  assert.equal(calls, 0)
})

test('maps cancellation during fetch to a sanitized incomplete-cost error', async () => {
  const controller = new AbortController()
  const privatePrompt = 'private-cancelled-prompt'
  let markStarted: () => void = () => {}
  const started = new Promise<void>(resolve => { markStarted = resolve })
  const pending = withFetch((async (_url, init) => new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal
    markStarted()
    if (!(signal instanceof AbortSignal)) {
      reject(new Error('request signal missing'))
      return
    }
    signal.addEventListener('abort', () => reject(new Error(apiKey + ' ' + privatePrompt)), { once: true })
  })) as typeof fetch, () => completeOpenRouter(input({ signal: controller.signal, messages: [
    { role: 'user', content: privatePrompt },
  ] })))
  await started
  controller.abort()
  const error = await captureError(() => pending)
  assert.equal(error.code, 'CANCELLED')
  assert.equal(error.cost.complete, false)
  assert.ok(!error.message.includes(apiKey))
  assert.ok(!error.message.includes(privatePrompt))
})
