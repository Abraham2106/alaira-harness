/** Synthetic adapters exercise admission; these checks are not native model benchmarks. */
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { LlmAdapter, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { expect, it, onTestFinished, vi } from 'vitest'
import ContextPolicy from '../src/index.ts'
import { admitRequest, parseOverlays, resolvePolicy } from '../src/policy.ts'
import type { ContextOverlay } from '../src/types.ts'

const limits = { maxInputBytes: 100_000, maxEstimatedInputTokens: 10_000, maxOutputTokens: 64 }
const overlay: ContextOverlay = { version: 1, id: 'local', revision: 1, source: 'owner', provider: 'fixture', model: 'model', limits }
const request: GenerateOptions = { provider: 'fixture', model: 'model', maxTokens: 32, messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }] }

it.each([
  { value: [{ ...overlay, version: 2 }], error: 'overlay.version' },
  { value: [{ ...overlay, limits: { ...limits, maxOutputTokens: 0 } }], error: 'limits.maxOutputTokens' },
  { value: [{ ...overlay, compaction: { auto: true } }], error: 'overlay.compaction' },
  { value: [{ ...overlay, limits: { ...limits, permissions: 'all' } }], error: 'limits.permissions' },
  { value: [overlay, { ...overlay, id: 'other' }], error: 'duplicate' },
  { value: [{ ...overlay, source: 'secret\nvalue' }], error: 'overlay.source' },
])('rejects the complete invalid overlay table %#', ({ value, error }) => {
  expect(() => parseOverlays(value)).toThrow(error)
  expect(overlay.limits).toEqual(limits)
})

it('canonicalizes key order and reports backend/deployment precedence without resizing models', () => {
  const canonical = parseOverlays([overlay])[0]!
  const reordered = parseOverlays([{ limits, model: 'model', provider: 'fixture', source: 'owner', revision: 1, id: 'local', version: 1 }])[0]!
  const state = resolvePolicy(canonical, { ...limits, maxInputBytes: 500 }, 40)
  expect(state.sha256).toBe(resolvePolicy(reordered, limits).sha256)
  expect(state).toMatchObject({ applied: { maxInputBytes: 500, maxOutputTokens: 39, maxEstimatedInputTokens: 1 }, sources: { maxInputBytes: 'deployment', maxOutputTokens: 'backend', maxEstimatedInputTokens: 'backend' } })
  expect(resolvePolicy(canonical, limits).backendWindow).toBe('unknown')
})

it('counts UTF-8 envelope wrappers and all tools at the exact byte limit', () => {
  const value = { ...request, system: '中文', tools: [{ name: 'test', description: 'é', parameters: { type: 'object' as const } }] }
  const envelope = JSON.stringify({ system: value.system, messages: value.messages, tools: value.tools, toolHistory: value.toolHistory })
  const bytes = Buffer.byteLength(envelope, 'utf8')
  const exact = resolvePolicy(overlay, { ...limits, maxInputBytes: bytes })
  expect(() => { admitRequest(value, exact) }).not.toThrow()
  expect(() => { admitRequest(value, resolvePolicy(overlay, { ...limits, maxInputBytes: bytes - 1 })) }).toThrow('byte limit')
  expect(() => { admitRequest(value, resolvePolicy(overlay, { ...limits, maxEstimatedInputTokens: 1 })) }).toThrow('estimated token')
})

async function setup(window: number | undefined = 4096) {
  const ctx = new Context(), dispatched = vi.fn()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(LlmRuntime)
  class Adapter extends LlmAdapter {
    override listModels(provider: string) { return Promise.resolve([{ provider, id: 'model', name: 'Fixture' }]) }
    override resolveModel(provider: string, id: string) { return Promise.resolve({ provider, id, name: 'Fixture', ...(window === undefined ? {} : { context: { contextWindow: window } }) }) }
    async *stream(input: GenerateOptions): AsyncIterable<StreamChunk> { dispatched(input); yield { type: 'finish', reason: { kind: 'stop' } } }
  }
  ctx.llm.registerAdapter(['fixture'], new Adapter())
  const fiber = await ctx.plugin(ContextPolicy, { deployment: limits, overlays: [overlay] })
  return { ctx, dispatched, fiber }
}
async function consume(stream: AsyncIterable<StreamChunk>) { for await (const _chunk of stream) {} }

it('preserves frozen accepted requests and rejects unsupported output/media before dispatch', async () => {
  const { ctx, dispatched } = await setup()
  const frozen = Object.freeze({ ...request })
  await consume(ctx.llm.stream(frozen))
  expect(dispatched).toHaveBeenCalledOnce()
  expect(frozen.maxTokens).toBe(32)
  await expect(consume(ctx.llm.stream({ ...request, maxTokens: 65 }))).rejects.toThrow('output limit')
  const { maxTokens: _max, ...missing } = request
  await expect(consume(ctx.llm.stream(missing))).rejects.toThrow('output limit')
  const media = { ...request, messages: [{ role: 'user' as const, content: [{ type: 'unpriced-media', secret: 'not echoed' }] }] }
  expect(() => { admitRequest(media as unknown as GenerateOptions, resolvePolicy(overlay, limits)) }).toThrow('this media')
  expect(dispatched).toHaveBeenCalledOnce()
})

it('applies output preferences in agent/request and withdraws enforcement with its owner', async () => {
  const { ctx, dispatched, fiber } = await setup()
  // Direct dispatch checks the real waterfall without constructing a fake Agent or writing session events.
  const config = await ctx.waterfall('agent/request', { signal: new AbortController().signal } as never, () => Promise.resolve({ provider: 'fixture', model: 'model', maxTokens: 128 }))
  expect(config.maxTokens).toBe(64)
  await fiber.dispose()
  await consume(ctx.llm.stream({ ...request, maxTokens: 128 }))
  expect(dispatched).toHaveBeenCalledOnce()
})

it('leaves other exact routes unchanged and honours caller cancellation', async () => {
  const { ctx, dispatched } = await setup()
  await consume(ctx.llm.stream({ ...request, model: 'other', maxTokens: 128 }))
  const caller = new AbortController(); caller.abort()
  await expect(consume(ctx.llm.stream({ ...request, signal: caller.signal }))).rejects.toThrow()
  expect(dispatched).toHaveBeenCalledOnce()
})
