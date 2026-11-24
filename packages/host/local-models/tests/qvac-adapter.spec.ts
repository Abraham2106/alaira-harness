/** Transport-level SDK doubles verify the bridge without claiming native model inference. */
import { expect, it, vi } from 'vitest'
import { QvacAdapter } from '../src/qvac-adapter.ts'
import type { QvacSdk } from '../src/qvac-adapter.ts'

const model = { id: 'local-id', name: 'local.gguf', path: 'C:/models/local.gguf' }
it('allows a cold native worker to finish after fifteen seconds and shares its health result', async () => {
  vi.useFakeTimers()
  try {
    const { sdk, adapter } = fixture([])
    sdk.getSystemResources = vi.fn(() => new Promise(resolve => setTimeout(() => resolve({ capabilities: {} }), 16_845)))
    const first = adapter.probe()
    expect(adapter.probe()).toBe(first)
    await vi.advanceTimersByTimeAsync(16_845)
    await expect(first).resolves.toEqual({ capabilities: {} })
    expect(sdk.getSystemResources).toHaveBeenCalledOnce()
    await adapter.dispose()
  } finally { vi.useRealTimers() }
})

it('reports a native worker that exceeds the configured health deadline', async () => {
  vi.useFakeTimers()
  try {
    const { sdk } = fixture([])
    sdk.getSystemResources = vi.fn(() => new Promise(() => {}))
    const adapter = new QvacAdapter(() => [model], async () => model, async () => sdk, { probeTimeoutMs: 1000 })
    const result = expect(adapter.probe()).rejects.toThrow('health check timed out')
    await vi.advanceTimersByTimeAsync(1000)
    await result
    await adapter.dispose()
  } finally { vi.useRealTimers() }
})

it('passes a verified local file and the actual CPU context plan to native fit assessment',async()=>{
  const { sdk,adapter }=fixture([]);sdk.assessModelFit=vi.fn(async()=>({ verdict:'unknown',reasons:['CPU native bound unavailable'],assumptions:[] }))
  await expect(adapter.assess(model.id)).resolves.toMatchObject({ verdict:'unknown' })
  expect(sdk.assessModelFit).toHaveBeenCalledWith({ models:[{ modelSrc:model.path,modelType:'llamacpp-completion',modelConfig:{ ctx_size:4096,parallel:1,device:'cpu' } }],execution:'sequential',policy:'interactive-v1' })
})
function fixture(events: Record<string, unknown>[], final = { stopReason: 'eos', toolCalls: [] as unknown[] }) {
  const sdk: QvacSdk = {
    loadModel: vi.fn(async () => 'native-id'), unloadModel: vi.fn(async () => {}), close: vi.fn(async () => {}), cancel: vi.fn(async () => {}),
    completion: vi.fn(() => ({ requestId: 'request-1', events: (async function* () { yield* events })(), final: Promise.resolve(final) })),
  }
  return { sdk, adapter: new QvacAdapter(() => [model], async () => model, async () => sdk) }
}

it('streams content and structured tool calls, leaving tool execution to Harness', async () => {
  const { sdk, adapter } = fixture([
    { type: 'contentDelta', text: 'Hello' },
    { type: 'toolCall', call: { id: 'call-1', name: 'read_file', arguments: { path: 'README.md' } } },
  ])
  const chunks = []
  for await (const chunk of adapter.stream({ provider: 'alaira-qvac', model: model.id, messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }], tools: [{ name: 'read_file', description: 'Read', parameters: { type: 'object', properties: {} } }] })) chunks.push(chunk)
  expect(chunks).toContainEqual({ type: 'text-delta', index: 0, text: 'Hello' })
  expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'tool-calls' } })
  expect(sdk.unloadModel).toHaveBeenCalledWith({ modelId: 'native-id' })
  const request = vi.mocked(sdk.completion).mock.calls[0]![0]
  expect(request['tools']).toEqual([{ type: 'function', name: 'read_file', description: 'Read', parameters: { type: 'object', properties: {} } }])
  await adapter.dispose()
  expect(sdk.close).toHaveBeenCalledOnce()
})

it('cancels the SDK operation and unloads weights when the consumer stops streaming', async () => {
  const { sdk, adapter } = fixture([{ type: 'contentDelta', text: 'Hello' }])
  for await (const _chunk of adapter.stream({ provider: 'alaira-qvac', model: model.id, messages: [] })) break
  expect(sdk.cancel).toHaveBeenCalledWith({ requestId: 'request-1' })
  expect(sdk.unloadModel).toHaveBeenCalledOnce()
})

it('refuses unsupported content and unloads after failure', async () => {
  const { sdk, adapter } = fixture([])
  const stream = adapter.stream({ provider: 'alaira-qvac', model: model.id, messages: [], stop: ['stop'] })
  await expect(async () => { for await (const _chunk of stream) {} }).rejects.toThrow('does not expose')
  expect(sdk.unloadModel).toHaveBeenCalledOnce()
})

it('lists and resolves registered models without reading their weights, while still verifying them on load', async () => {
  const verify = vi.fn(async () => model)
  const { sdk } = fixture([])
  const adapter = new QvacAdapter(() => [model], verify, async () => sdk)
  expect(await adapter.listModels('alaira-qvac')).toHaveLength(1)
  expect((await adapter.resolveModel('alaira-qvac', model.id)).id).toBe(model.id)
  expect(verify).not.toHaveBeenCalled()
  await adapter.activate(model.id)
  expect(verify).toHaveBeenCalledWith(model.id)
  await adapter.dispose()
})
