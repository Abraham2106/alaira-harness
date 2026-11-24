import { expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { ModelTokenMeter, type ModelDriver, type DriverId } from '../src/index.ts'

const request: GenerateOptions = { provider: 'fixture', model: 'fixture', messages: [] }
function driver(chunks: readonly StreamChunk[], fail = false): ModelDriver {
  return {
    metadata: { apiVersion: 1, id: brandString<DriverId>('cost-fixture'), kind: 'model', tools: 'none', implementation: { name: 'fixture', version: '1' } },
    async *stream() { for (const chunk of chunks) yield chunk; if (fail) throw new Error('stream failed') },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
  }
}
async function consume(meter: ModelTokenMeter, model: ModelDriver): Promise<void> {
  for await (const chunk of meter.stream(model, request)) { void chunk }
}

it('uses the final per-call usage and retains failed-call tokens without certifying completeness', async () => {
  const meter = new ModelTokenMeter()
  await consume(meter, driver([
    { type: 'usage', usage: { inputTokens: 5, outputTokens: 1 } },
    { type: 'usage', usage: { inputTokens: 5, outputTokens: 3 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]))
  expect(meter.snapshot()).toEqual({ unit: 'tokens', total: 8, modelCalls: 1, complete: true })
  await expect(consume(meter, driver([{ type: 'usage', usage: { inputTokens: 2, outputTokens: 1 } }], true))).rejects.toThrow('stream failed')
  expect(meter.snapshot()).toEqual({ unit: 'tokens', total: 11, modelCalls: 2, complete: false })
})

it('counts cached input in total tokens and rejects invalid cache counts', async () => {
  const meter = new ModelTokenMeter()
  await consume(meter, driver([
    { type: 'usage', usage: { inputTokens: 5, outputTokens: 3, cacheReadTokens: 10, cacheWriteTokens: 2 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]))
  expect(meter.snapshot()).toEqual({ unit: 'tokens', total: 20, modelCalls: 1, complete: true })
  await consume(meter, driver([
    { type: 'usage', usage: { inputTokens: 5, outputTokens: 3, cacheReadTokens: -1 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]))
  expect(meter.snapshot().complete).toBe(false)
})

it.each([undefined, Number.NaN, -1])('keeps absent or invalid usage (%s) unavailable instead of substituting time', async (tokens) => {
  const meter = new ModelTokenMeter()
  const chunks: StreamChunk[] = tokens === undefined ? [] : [{ type: 'usage', usage: { inputTokens: tokens, outputTokens: 1 } }]
  await consume(meter, driver([...chunks, { type: 'finish', reason: { kind: 'stop' } }]))
  expect(meter.snapshot()).toEqual({ unit: 'tokens', total: 0, modelCalls: 1, complete: false })
})
