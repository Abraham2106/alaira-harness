/** Actual SDK HTTP/SSE transport, without downloading weights or calling a cloud provider. */
import { createServer, type ServerResponse } from 'node:http'
import { afterEach, expect, it, vi } from 'vitest'
import { MessageId, ToolCallId } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { LlamaCppAdapter } from '../src/llama-adapter.ts'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { DriverId } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { DriverError } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { deadline } from '@deepseek-ai/dsh-timeout'
import { modelDriver } from '../src/model-driver.ts'
import { exerciseModelDriverContract } from '@deepseek-ai/dsh-alaira-kernel-contracts/src/conformance.ts'
import type { LlamaModel } from '../src/llama-adapter.ts'

const models: LlamaModel[] = ['a', 'b', 'c'].map(id => ({ id, name: `${id}.gguf`, path: `C:/models/${id}.gguf` }))
const settings = { contextWindow: 2048, maxTokens: 256, temperature: 1, topP: 0.95 }
const cleanups: (() => Promise<void>)[] = []
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close() })

function event(delta: object, finish_reason: string | null = null) { return { id: 'chat-1', object: 'chat.completion.chunk', created: 1, model: 'a', choices: [{ index: 0, delta, finish_reason }] } }
function send(res: ServerResponse, value: object) { res.write(`data: ${JSON.stringify(value)}\n\n`) }
function end(res: ServerResponse) { res.end('data: [DONE]\n\n') }
async function server(reply: (res: ServerResponse, request: Record<string, unknown>) => void) {
  const requests: Record<string, unknown>[] = []
  const authorizations: (string | undefined)[] = []
  const responses = new Set<ServerResponse>()
  const host = createServer(async (req, res) => {
    responses.add(res); res.once('close', () => responses.delete(res))
    const chunks = []; for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>
    requests.push(body); authorizations.push(req.headers.authorization)
    res.setHeader('Content-Type', body.stream ? 'text/event-stream' : 'application/json')
    reply(res, body)
  })
  await new Promise<void>(resolve => host.listen(0, '127.0.0.1', resolve))
  cleanups.push(async () => {
    for (const response of responses) response.destroy()
    host.closeAllConnections()
    await new Promise<void>((resolve, reject) => host.close(error => error ? reject(error) : resolve()))
  })
  const address = host.address(); if (!address || typeof address === 'string') throw new Error('No mock address')
  return { baseURL: `http://127.0.0.1:${address.port}/v1`, requests, authorizations }
}
function adapter(baseURL: string) {
  const verify = vi.fn(async (id: string) => { const entry = models.find(model => model.id === id); if (!entry) throw new Error('Unknown model'); return entry })
  const runtime = { startModel: vi.fn(async (entry: LlamaModel) => ({ baseURL, apiKey: 'private-local-key', model: entry.id })) }
  const subject = new LlamaCppAdapter(() => models, verify, runtime, settings)
  cleanups.push(() => subject.dispose())
  return { subject, runtime, verify }
}
async function collect(subject: Pick<LlamaCppAdapter,'stream'>, overrides: Partial<GenerateOptions> = {}) {
  const chunks: StreamChunk[] = []
  for await (const chunk of subject.stream({ provider: 'alaira-llamacpp', model: 'a', messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }], ...overrides })) chunks.push(chunk)
  return chunks
}

it.each(['cancel','deadline'])('preserves driver %s classification over the live HTTP transport',async(mode)=>{
  let received!:()=>void
  const started=new Promise<void>((resolve)=>{received=resolve})
  const host=await server((res)=>{send(res,event({ content:'partial' }));received()})
  const { subject }=adapter(host.baseURL)
  const driver=modelDriver({
    apiVersion:1,id:brandString<DriverId>('http-fixture'),kind:'model',
    implementation:{ name:'http-fixture',version:'1' },tools:'declarative',
  },subject,()=>subject.dispose())
  const caller=new AbortController()
  using bound=deadline(caller.signal,1000,DriverError.deadlineCode)
  const run=collect(driver,{ signal:bound.signal })
  const rejected=expect(run).rejects.toMatchObject({ code:mode==='cancel'?'ABORTED':'TIMEOUT' })
  if(mode==='cancel'){await started;caller.abort('private caller reason')}
  await rejected
  await driver.dispose()
})

it('passes shared driver conformance through the existing HTTP transport and owned cleanup', async () => {
  const host = await server((res) => { send(res, event({ content: 'OK' }, 'stop')); end(res) })
  const { subject, runtime } = adapter(host.baseURL)
  const close = vi.fn(() => subject.dispose())
  const driver = modelDriver({
    apiVersion: 1, id: brandString<DriverId>('http-fixture'), kind: 'model',
    implementation: { name: 'http-fixture', version: '1' }, tools: 'declarative',
  }, subject, close)
  expect(runtime.startModel).not.toHaveBeenCalled()
  const chunks = await exerciseModelDriverContract(driver, {
    provider: 'alaira-llamacpp', model: 'a', messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
  })
  expect(chunks).toContainEqual({ type: 'block-end', index: 0, block: { type: 'text', text: 'OK' } })
  await Promise.all([driver.dispose(), driver.dispose()])
  expect(close).toHaveBeenCalledTimes(1)
})

it('streams reasoning, text and split tool arguments through the real OpenAI SDK', async () => {
  const host = await server((res) => {
    send(res, event({ reasoning_content: 'Consider.' }))
    send(res, event({ content: 'Checking.' }))
    send(res, event({ tool_calls: [{ index: 0, id: 'call-1', type: 'function', function: { name: 'lookup', arguments: '{"key":' } }] }))
    send(res, event({ tool_calls: [{ index: 0, function: { arguments: '"answer"}' } }] }, 'tool_calls'))
    send(res, { ...event({}), choices: [], usage: { prompt_tokens: 14, completion_tokens: 9, total_tokens: 23 } })
    end(res)
  })
  const { subject } = adapter(host.baseURL)
  const chunks = await collect(subject, { system: 'Be brief.', tools: [{ name: 'lookup', description: 'Look up a value.', parameters: { type: 'object', properties: { key: { type: 'string' } } } }] })
  expect(host.authorizations).toEqual(['Bearer private-local-key'])
  expect(host.requests[0]).toMatchObject({ model: 'a', stream: true, temperature: 1, top_p: 0.95, max_tokens: 256, chat_template_kwargs: { enable_thinking: false }, tools: [{ type: 'function', function: { name: 'lookup' } }], messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'Hello' }] })
  expect(chunks).toContainEqual({ type: 'block-end', index: 0, block: { type: 'reasoning', text: 'Consider.' } })
  expect(chunks).toContainEqual({ type: 'block-end', index: 1, block: { type: 'text', text: 'Checking.' } })
  expect(chunks).toContainEqual({ type: 'block-end', index: 2, block: { type: 'tool-call', id: ToolCallId('call-1'), name: 'lookup', arguments: '{"key":"answer"}' } })
  expect(chunks).toContainEqual({ type: 'usage', usage: { inputTokens: 14, outputTokens: 9 } })
  expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'tool-calls' } })
})

it('sends the explicit sampler seed through the real SDK HTTP payload', async () => {
  const host = await server((res) => { send(res, event({ content: 'OK' }, 'stop')); end(res) })
  const { subject } = adapter(host.baseURL)
  await collect(subject, { seed: 1137351193, temperature: 0.7 })
  expect(host.requests).toHaveLength(1)
  expect(host.requests[0]).toMatchObject({ seed: 1137351193, temperature: 0.7 })
  await expect(collect(subject, { seed: 0xffffffff })).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  expect(host.requests).toHaveLength(1)
})

it('replays completed tool calls and results while preserving the protocol call id', async () => {
  const host = await server((res) => { send(res, event({ content: 'Done' }, 'stop')); end(res) })
  const { subject } = adapter(host.baseURL)
  await collect(subject, { messages: [
    { role: 'assistant', id: MessageId('assistant-1'), source: { kind: 'model', provider: 'alaira-llamacpp', model: 'a' }, content: [{ type: 'tool-call', id: ToolCallId('call-1'), name: 'lookup', arguments: '{}' }] },
    { role: 'tool', id: MessageId('tool-1'), source: { kind: 'tool', callId: ToolCallId('call-1') }, toolCallId: ToolCallId('call-1'), content: [{ type: 'text', text: '42' }] },
  ], maxTokens: 10000, stop: ['END'] })
  expect(host.requests[0]).toMatchObject({ max_tokens: 256, stop: ['END'], messages: [{ role: 'assistant', content: null, tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'lookup', arguments: '{}' } }] }, { role: 'tool', content: '42', tool_call_id: 'call-1' }] })
})

it('only probes during activation and restarts on demand after the runtime endpoint changes', async () => {
  const first = await server(res => res.end(JSON.stringify({ id: 'probe', choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] })))
  const second = await server((res) => { send(res, event({ content: 'Restarted' }, 'stop')); end(res) })
  const { subject, runtime, verify } = adapter(first.baseURL)
  expect((await subject.resolveModel('alaira-llamacpp', 'a')).defaultMaxTokens).toBe(256)
  await subject.listModels('alaira-llamacpp')
  expect(verify).not.toHaveBeenCalled()
  expect(runtime.startModel).not.toHaveBeenCalled()
  await subject.activate('a')
  runtime.startModel.mockImplementation(async entry => ({ baseURL: second.baseURL, apiKey: 'private-local-key', model: entry.id }))
  expect(await collect(subject)).toContainEqual(expect.objectContaining({ type: 'text-delta', text: 'Restarted' }))
  expect(runtime.startModel).toHaveBeenCalledTimes(2)
  expect(first.requests[0]).toMatchObject({ max_tokens: 16, chat_template_kwargs: { enable_thinking: false } })
})

it('does not select a model when its activation probe returns empty content', async () => {
  const host = await server(res => res.end(JSON.stringify({ choices: [{ message: { content: '' } }] })))
  await expect(adapter(host.baseURL).subject.activate('a')).rejects.toThrow('did not produce a chat response')
})

it('cancels a queued model switch without releasing the currently generating model', async () => {
  let release!: () => void
  let started!: () => void
  const received = new Promise<void>((resolve) => { started = resolve })
  const host = await server((res) => {
    send(res, event({ content: 'A' })); started()
    release = () => { send(res, event({}, 'stop')); end(res) }
  })
  const { subject, runtime } = adapter(host.baseURL)
  const first = collect(subject)
  await received
  const cancel = new AbortController()
  const second = collect(subject, { model: 'b', signal: cancel.signal })
  const secondRejected = expect(second).rejects.toMatchObject({ code: 'ABORTED' })
  cancel.abort()
  await secondRejected
  expect(runtime.startModel).toHaveBeenCalledTimes(1)
  release()
  await first
})

it('aborts a live SDK request and allows the next request to use the runtime', async () => {
  let started!: () => void
  const received = new Promise<void>((resolve) => { started = resolve })
  let count = 0
  const host = await server((res) => {
    send(res, event({ content: 'Hello' })); started()
    if (++count > 1) { send(res, event({}, 'stop')); end(res) }
  })
  const { subject } = adapter(host.baseURL)
  const cancel = new AbortController()
  const run = collect(subject, { signal: cancel.signal })
  const rejected = expect(run).rejects.toMatchObject({ code: 'ABORTED' })
  await received; cancel.abort(); await rejected
  expect((await collect(subject)).at(-1)).toEqual({ type: 'finish', reason: { kind: 'stop' } })
})

it.each([
  [event({ content: 'truncated' })],
  [event({ tool_calls: [{ index: 0, id: 'bad', type: 'function', function: { name: 'lookup', arguments: '{bad}' } }] }, 'tool_calls')],
  [event({ tool_calls: [{ index: 0, id: 'bad', type: 'function', function: { name: 'lookup', arguments: '{}' } }] }, 'length')],
].map(events => ({ events })))('refuses incomplete or malformed local responses', async ({ events }) => {
  const host = await server((res) => { for (const value of events) send(res, value); end(res) })
  await expect(collect(adapter(host.baseURL).subject)).rejects.toThrow()
})

it('refuses a remote endpoint before transmitting a prompt', async () => {
  const { subject } = adapter('https://api.example.test/v1')
  await expect(collect(subject)).rejects.toThrow('authenticated loopback')
})

it('preloads once for concurrent chat opens without sending a prompt', async () => {
  const host = await server(() => { throw new Error('Preloading must not generate text') })
  const { subject, runtime, verify } = adapter(host.baseURL)
  await Promise.all([subject.prepare('a'), subject.prepare('a')])
  expect(runtime.startModel).toHaveBeenCalledTimes(1)
  expect(verify).toHaveBeenCalledTimes(1)
  expect(host.requests).toEqual([])
  expect(subject.preloadError).toBeUndefined()
})

it('reports preload failures and retries normally on the next chat open', async () => {
  const host = await server(() => {})
  const { subject, verify } = adapter(host.baseURL)
  verify.mockRejectedValueOnce(new Error('Model changed'))
  await expect(subject.prepare('a')).rejects.toThrow('Model changed')
  expect(subject.preloadError).toBe('Model changed')
  await subject.prepare('a')
  expect(subject.preloadError).toBeUndefined()
})

it('keeps the last opened chat prepared across a rapid A to B to A switch', async () => {
  const host = await server(() => {})
  const { subject, runtime } = adapter(host.baseURL)
  let release!: () => void
  let started!: () => void
  const loading = new Promise<void>((resolve) => { started = resolve })
  const gate = new Promise<void>((resolve) => { release = resolve })
  runtime.startModel.mockImplementationOnce(async (entry) => {
    started(); await gate
    return { baseURL: host.baseURL, apiKey: 'private-local-key', model: entry.id }
  })
  const first = subject.prepare('a')
  await loading
  const other = subject.prepare('b')
  const last = subject.prepare('a')
  release()
  await Promise.all([first, other, last])
  expect(runtime.startModel.mock.calls.map(([entry]) => entry.id)).toEqual(['a', 'a'])
  expect(subject.preloadError).toBeUndefined()
})

it('preserves disjoint cached token accounting for repeated chat prefixes', async () => {
  const host = await server((res) => {
    send(res, event({ content: 'Hola' }, 'stop'))
    send(res, {
      ...event({}),
      choices: [],
      usage: {
        prompt_tokens: 100,
        completion_tokens: 2,
        total_tokens: 102,
        prompt_tokens_details: { cached_tokens: 90 },
      },
    })
    end(res)
  })
  const chunks = await collect(adapter(host.baseURL).subject)
  expect(host.requests[0]).toMatchObject({ cache_prompt: true })
  expect(chunks).toContainEqual({ type: 'usage', usage: { inputTokens: 10, outputTokens: 2, cacheReadTokens: 90 } })
})
