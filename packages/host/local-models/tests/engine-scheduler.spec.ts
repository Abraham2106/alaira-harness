import { expect, it } from 'vitest'
import { LocalEngineScheduler } from '../src/engine-scheduler.ts'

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
