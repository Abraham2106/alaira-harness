/** Synthetic conformance is independent of accounts, GPU and native backends. */
import { randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import DriverRegistry, { DriverError, type DriverId, type DriverRunId, type DriverAuditRecord } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { exerciseAgentDriverContract, exerciseModelDriverContract, exerciseDriverAuditContract } from '@deepseek-ai/dsh-alaira-kernel-contracts/src/conformance.ts'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { deadline } from '@deepseek-ai/dsh-timeout'
import { expect, it, onTestFinished, vi } from 'vitest'
import ScriptedDrivers from '../src/index.ts'
import { ScriptedModelDriver } from '../src/scripted.ts'

const id = brandString<DriverId>('fixture-model')
const text: StreamChunk[] = [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text: 'ready' },
  { type: 'block-end', index: 0, block: { type: 'text', text: 'ready' } },
  { type: 'finish', reason: { kind: 'stop' } },
]
const request: GenerateOptions = { provider: id, model: 'scripted', messages: [] }
async function setup() {
  const ctx = new Context()
  await ctx.plugin(DriverRegistry)
  const fiber = ctx.plugin(ScriptedDrivers)
  await fiber
  onTestFinished(() => ctx.fiber.dispose())
  return { ctx, fiber }
}
async function agentRequest(ctx: Context, signal = new AbortController().signal) {
  await mountAgentLoopTestDependencies(ctx)
  const harness = await mountAgentLoopTestHarness(ctx)
  const parent = await harness.create(SessionId(randomUUID()), { provider: 'fixture', model: 'unused' })
  return { parent, cwd: process.cwd(), prompt: [{ type: 'text' as const, text: 'synthetic task' }], signal }
}
async function drain(stream: AsyncIterable<StreamChunk>) { for await (const _chunk of stream) { /* Consume the complete outcome. */ } }

it('discovers without execution, emits upstream chunks and cleans registrations on fixture unload', async () => {
  const { ctx, fiber } = await setup()
  const model = ctx.scriptedDrivers.model(id, [{ end: 'success', output: text }])
  expect(ctx.alairaDrivers.list()).toMatchObject([{ metadata: { apiVersion: 1, kind: 'model' }, disposing: false }])
  expect(model.resources).toMatchObject({ active: 0, remaining: 1, disposals: 0 })
  expect(await exerciseModelDriverContract(ctx.alairaDrivers.model(id), request)).toEqual(text)
  expect(model.resources).toMatchObject({ active: 0, remaining: 0, listeners: 0 })
  await fiber.dispose()
  expect(ctx.alairaDrivers.list()).toEqual([])
  expect(model.resources.disposals).toBe(1)
  await model.dispose()
  expect(model.resources.disposals).toBe(1)
  expect(() => ctx.alairaDrivers.model(id)).toThrow('unavailable')
})

it('retains tool calls as upstream data, without executing tools inside a model driver', async () => {
  const { ctx } = await setup()
  const call = { type: 'tool-call' as const, id: ToolCallId('fixture-call'), name: 'inspect', arguments: '{}' }
  const model = ctx.scriptedDrivers.model(id, [{ end: 'success', output: [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'block-end', index: 0, block: call },
    { type: 'finish', reason: { kind: 'stop' } },
  ] }])
  const chunks = await exerciseModelDriverContract(model, {
    ...request, tools: [{ name: 'inspect', description: 'Synthetic tool', parameters: { type: 'object', properties: {} } }],
  })
  expect(chunks).toContainEqual({ type: 'block-end', index: 0, block: call })
  expect(model.resources.active).toBe(0)
})

it('reports provider failures after partial output and refuses extra invocations', async () => {
  const { ctx } = await setup()
  const model = ctx.scriptedDrivers.model(id, [{ end: 'error', output: text.slice(0, 2) }])
  await expect(exerciseModelDriverContract(model, request)).rejects.toMatchObject({ code: 'PROVIDER_ERROR' })
  expect(model.resources).toMatchObject({ active: 0, listeners: 0, remaining: 0 })
  await expect(drain(model.stream(request))).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
})

for (const mode of ['cancel', 'timeout'] as const) {
  it(`classifies model ${mode} through one composed signal and releases timers/listeners`, async () => {
    const { ctx } = await setup()
    const model = ctx.scriptedDrivers.model(id, [{ end: 'abort' }])
    const caller = new AbortController()
    vi.useFakeTimers()
    onTestFinished(() => { vi.useRealTimers() })
    {
      using bound = deadline(caller.signal, 1000, DriverError.deadlineCode)
      const pending = expect(drain(model.stream({ ...request, signal: bound.signal })))
        .rejects.toMatchObject({ code: mode === 'cancel' ? 'ABORTED' : 'TIMEOUT' })
      expect(model.resources).toMatchObject({ active: 1, listeners: 1 })
      if (mode === 'cancel') caller.abort('private caller detail')
      else await vi.advanceTimersByTimeAsync(1000)
      await pending
    }
    expect(model.resources).toMatchObject({ active: 0, listeners: 0 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it(`classifies agent ${mode} without changing upstream run ownership`, async () => {
    const { ctx } = await setup()
    const input = await agentRequest(ctx)
    const agent = ctx.scriptedDrivers.agent(id, [{ end: 'abort' }])
    const caller = new AbortController()
    vi.useFakeTimers()
    onTestFinished(() => { vi.useRealTimers() })
    {
      using bound = deadline(caller.signal, 1000, DriverError.deadlineCode)
      const run = await agent.start({ ...input, signal: bound.signal })
      expect(agent.resources).toMatchObject({ active: 1, listeners: 1 })
      if (mode === 'cancel') caller.abort('private caller detail')
      else await vi.advanceTimersByTimeAsync(1000)
      const result = await run.result
      expect(result).toMatchObject({ stopReason: 'aborted', failure: { code: mode === 'cancel' ? 'ABORTED' : 'TIMEOUT' } })
      expect(result.diagnostic).not.toContain('private caller detail')
      await run.dispose()
      await run.dispose()
    }
    expect(agent.resources).toMatchObject({ active: 0, listeners: 0 })
    expect(vi.getTimerCount()).toBe(0)
  })
}

it('publishes agent success and child failure while cleaning each owned handle', async () => {
  const { ctx } = await setup()
  const input = await agentRequest(ctx)
  const output = [{ type: 'text' as const, text: 'verified fixture' }]
  const agent = ctx.scriptedDrivers.agent(id, [{ end: 'success', output }, { end: 'error' }])
  expect(await exerciseAgentDriverContract(agent, input)).toMatchObject({ stopReason: 'completed', output })
  const failed = await agent.start(input)
  expect(await failed.result).toMatchObject({ stopReason: 'error', failure: { code: 'PROVIDER_ERROR' } })
  await failed.dispose()
  expect(agent.resources).toMatchObject({ active: 0, listeners: 0, remaining: 0 })
})

it('disposes a model even while its consumer is paused between chunks', async () => {
  const { ctx } = await setup()
  const model = ctx.scriptedDrivers.model(id, [{ end: 'success', output: text }])
  const stream = model.stream(request)[Symbol.asyncIterator]()
  await stream.next()
  expect(model.resources.active).toBe(1)
  await model.dispose()
  expect(model.resources).toMatchObject({ active: 0, listeners: 0, disposals: 1 })
  expect(await stream.next()).toMatchObject({ done: true })
})

it('retains both the primary failure and a subsequent handle-cleanup failure', async () => {
  const { ctx } = await setup()
  const input = await agentRequest(ctx)
  const agent = ctx.scriptedDrivers.agent(id, [])
  const primary = new Error('Synthetic infrastructure failure')
  const cleanup = new Error('Synthetic handle cleanup failure')
  agent.start = async () => ({
    id: SessionId('failed-handle'), result: Promise.reject(primary), dispose: async () => { throw cleanup },
  })
  await expect(exerciseAgentDriverContract(agent, input)).rejects.toMatchObject({
    name: 'AggregateError', errors: [primary, cleanup],
  })
})

it('disposes one active agent handle independently and then closes its remaining sibling', async () => {
  const { ctx } = await setup()
  const input = await agentRequest(ctx)
  const agent = ctx.scriptedDrivers.agent(id, [{ end: 'abort' }, { end: 'abort' }])
  const first = await agent.start(input)
  const second = await agent.start(input)
  expect(agent.resources).toMatchObject({ active: 2, listeners: 2 })
  await first.dispose()
  expect(await first.result).toMatchObject({ stopReason: 'aborted', failure: { code: 'ABORTED' } })
  expect(agent.resources).toMatchObject({ active: 1, listeners: 1 })
  await agent.dispose()
  expect(await second.result).toMatchObject({ stopReason: 'aborted', failure: { code: 'ABORTED' } })
  expect(agent.resources).toMatchObject({ active: 0, listeners: 0, disposals: 1 })
})

it('rejects audit prefix replacement and append failure instead of certifying a successful write', async () => {
  const first: DriverAuditRecord = {
    runId: brandString<DriverRunId>('synthetic-run'), sessionId: SessionId('synthetic-session'), driverId: id,
    origin: 'evaluation', phase: 'started', at: '2026-11-03T00:00:00.000Z', native: { engine: 'synthetic', version: '1' },
  }
  const records: readonly [DriverAuditRecord, DriverAuditRecord] = [first, { ...first, phase: 'completed' }]
  const log: DriverAuditRecord[] = []
  await expect(exerciseDriverAuditContract({ append: async (row) => { log.push(row) } }, async () => log, records)).resolves.toBeUndefined()
  log.length = 0
  await expect(exerciseDriverAuditContract({ append: async (row) => { log.splice(0, log.length, row) } }, async () => log, records))
    .rejects.toThrow('committed prefix')
  await expect(exerciseDriverAuditContract({ append: async () => { throw new Error('Synthetic write failure') } }, async () => [], records))
    .rejects.toThrow('write failure')
})

it('rejects duplicate registration and keeps a cleanup failure quarantined', async () => {
  const { ctx } = await setup()
  const model = new ScriptedModelDriver(id, [])
  model.dispose = vi.fn(async () => { throw new Error('Synthetic cleanup failure') })
  const remove = ctx.alairaDrivers.registerModel(model)
  expect(() => ctx.alairaDrivers.registerModel(new ScriptedModelDriver(id, []))).toThrow('Duplicate')
  await expect(remove()).rejects.toThrow('cleanup failure')
  expect(() => ctx.alairaDrivers.model(id)).toThrow('unavailable')
  expect(ctx.alairaDrivers.list()).toMatchObject([{ disposing: true }])
  await expect(remove()).rejects.toThrow('cleanup failure')
  expect(model.dispose).toHaveBeenCalledOnce()
})

it('rejects unsupported versions and detects incomplete or post-completion streams', async () => {
  const { ctx } = await setup()
  const incompatible = new ScriptedModelDriver(id, [])
  Object.defineProperty(incompatible, 'metadata', { value: { ...incompatible.metadata, apiVersion: 2 } })
  expect(() => ctx.alairaDrivers.registerModel(incompatible)).toThrow('Unsupported')
  const missing = new ScriptedModelDriver(id, [{ end: 'success', output: text.slice(0, 3) }])
  await expect(exerciseModelDriverContract(missing, request)).rejects.toThrow('completion')
  const extra = new ScriptedModelDriver(id, [{ end: 'success', output: [text[3]!, text[1]!] }])
  await expect(exerciseModelDriverContract(extra, request)).rejects.toThrow('after completion')
  expect(extra.resources.active).toBe(0)
})
