import { expect, it, vi, onTestFinished } from 'vitest'
import { LocalEngineScheduler } from '../src/engine-scheduler.ts'
import { LlamaCppAdapter } from '../src/llama-adapter.ts'

it('keeps the current native owner when a queued model switch is cancelled', async () => {
  const scheduler = new LocalEngineScheduler()
  const release = await scheduler.acquire()
  const cancellation = new AbortController()
  const cancelled = expect(scheduler.acquire(cancellation.signal)).rejects.toBe('superseded')
  let entered = false
  const next = scheduler.control(async () => { entered = true })
  cancellation.abort('superseded')
  await cancelled
  expect(entered).toBe(false)
  release()
  await next
  expect(entered).toBe(true)
  await scheduler.drain()
})

it('holds memory across streamed output until consumer closure, then admits unload', async () => {
  const scheduler = new LocalEngineScheduler()
  const events: string[] = []
  const stream = scheduler.stream(async function* () {
    try { events.push('generation'); yield 'token' }
    finally { events.push('generation closed') }
  })[Symbol.asyncIterator]()
  expect(await stream.next()).toMatchObject({ value: 'token', done: false })
  const unload = scheduler.control(async () => { events.push('unload') })
  expect(events).toEqual(['generation'])
  await stream.return?.()
  await unload
  expect(events).toEqual(['generation', 'generation closed', 'unload'])
})

it('releases a failed operation without poisoning later native controls', async () => {
  const scheduler = new LocalEngineScheduler()
  await expect(scheduler.control(async () => { throw new Error('native allocation failed') }))
    .rejects.toThrow('native allocation failed')
  expect(await scheduler.control(async () => 'retry')).toBe('retry')
  const cancelled = new AbortController()
  cancelled.abort('already cancelled')
  await expect(scheduler.acquire(cancelled.signal)).rejects.toBe('already cancelled')
  await scheduler.drain()
})

it('prefers a recent user action without interrupting the active native owner', async () => {
  const scheduler = new LocalEngineScheduler(), release = await scheduler.acquire(), events: string[] = []
  const background = scheduler.control(async () => { events.push('background') }, 'background')
  const user = scheduler.control(async () => { events.push('user') })
  expect(events).toEqual([])
  release(); release()
  await Promise.all([background, user])
  expect(events).toEqual(['user', 'background'])
})

it('ages old background work ahead of newly submitted user actions', async () => {
  let now = 0
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
  onTestFinished(() => { clock.mockRestore() })
  const scheduler = new LocalEngineScheduler(), release = await scheduler.acquire(), events: string[] = []
  const background = scheduler.control(async () => { events.push('background') }, 'background')
  now = 5001
  const user = scheduler.control(async () => { events.push('user') })
  release()
  await Promise.all([background, user])
  expect(events).toEqual(['background', 'user'])
})

it('promotes the same queued preparation by original identity and preserves drain across cancellations', async () => {
  const scheduler = new LocalEngineScheduler(), release = await scheduler.acquire(), events: string[] = []
  const original = new AbortController(), inner = new AbortController(), cancelled = new AbortController()
  const background = scheduler.acquire(inner.signal, 'background', original.signal).then((done) => { events.push('promoted'); done() })
  const user = scheduler.control(async () => { events.push('other-user') })
  const rejected = expect(scheduler.acquire(cancelled.signal, 'background')).rejects.toBe('cancelled')
  const drained = scheduler.drain().then(() => { events.push('drained') })
  scheduler.promote(original.signal)
  cancelled.abort('cancelled')
  await rejected
  expect(events).toEqual([])
  release()
  await Promise.all([background, user, drained])
  expect(events).toEqual(['promoted', 'other-user', 'drained'])
})

it('promotes a queued llama preparation through its actual adapter without starting a second load', async () => {
  const scheduler = new LocalEngineScheduler(), release = await scheduler.acquire(), events: string[] = []
  const record = { id: 'fixture', name: 'fixture', path: 'fixture.gguf' }
  const startModel = vi.fn(() => {
    events.push('load')
    return Promise.resolve({ baseURL: 'http://127.0.0.1:1/v1', apiKey: 'synthetic', model: record.id })
  })
  const adapter = new LlamaCppAdapter(() => [record], () => Promise.resolve(record), { startModel }, {
    contextWindow: 2048, maxTokens: 128, temperature: 1, topP: 0.95,
  }, undefined, undefined, undefined, undefined, scheduler)
  const background = adapter.prepare(record.id, 'background')
  const other = scheduler.control(async () => { events.push('other-user') })
  expect(adapter.prepare(record.id, 'user')).toBe(background)
  expect(startModel).not.toHaveBeenCalled()
  release()
  try {
    await Promise.all([background, other])
    expect(events).toEqual(['load', 'other-user'])
    expect(startModel).toHaveBeenCalledOnce()
  } finally { await adapter.dispose() }
})
