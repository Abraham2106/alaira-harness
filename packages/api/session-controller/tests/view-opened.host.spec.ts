/** Follow-opening observers must not delay or invalidate Session history. */
import { Context } from '@deepseek-ai/cordis'
import { modelSelectionProjectionDefinition } from '@deepseek-ai/dsh-agent'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { HistoryController } from '../src/history/controller.ts'
import { WebController } from '../src/web/controller.ts'
import { installSessionReadTestServices } from './test-remote.ts'

async function harness() {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  installSessionReadTestServices(ctx)
  await ctx.sessionProjections.register(modelSelectionProjectionDefinition)
  onTestFinished(() => ctx.fiber.dispose())
  const pages = new HistoryController(ctx)
  const history = new WebController(ctx, pages, observation => observation[Symbol.dispose]())
  const session = ctx.sessions.create(undefined, { meta: { cwd: '/workspace' } })
  return { ctx, history, pages, session }
}

describe('Session view opening', () => {
  it('notifies each live reopening with the selected-model baseline without awaiting observers', async () => {
    const { ctx, history, session } = await harness()
    const selected = { provider: 'local', model: 'downloaded-model' }
    session.append('model/selection', selected)
    const unfinished = Promise.withResolvers<undefined>()
    onTestFinished(() => unfinished.resolve(undefined))
    const opened = vi.fn(() => unfinished.promise)
    ctx.on('api-session/view-opened', opened)
    const address = { kind: 'session' as const, sessionId: session.id }
    for (let opening = 1; opening <= 2; opening++) {
      const abort = new AbortController()
      const iterator = history.follow({ address }, abort.signal)[Symbol.asyncIterator]()
      const snapshot = await iterator.next()
      expect(snapshot).toMatchObject({ value: { type: 'snapshot' } })
      expect(opened).toHaveBeenCalledTimes(opening)
      expect(opened).toHaveBeenLastCalledWith(address, {
        asOfSeq: 0,
        values: { modelSelection: { lastUsed: null, next: selected } },
      })
      abort.abort()
      await iterator.next()
    }
  })

  it('contains synchronous and asynchronous observer failures and continues live events', async () => {
    const { ctx, history, session } = await harness()
    const warning = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    ctx.on('api-session/view-opened', () => { throw new Error('sync observer failed') })
    ctx.on('api-session/view-opened', async () => { throw new Error('async observer failed') })
    const succeeding = vi.fn()
    ctx.on('api-session/view-opened', succeeding)
    const abort = new AbortController()
    const iterator = history.follow({
      address: { kind: 'session', sessionId: session.id },
    }, abort.signal)[Symbol.asyncIterator]()
    await expect(iterator.next()).resolves.toMatchObject({ value: { type: 'snapshot' } })
    expect(succeeding).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(warning).toHaveBeenCalledWith(expect.stringContaining('view-opened observer failed')))
    const next = iterator.next()
    const event = session.append('turn/start', { turn: 1 })
    await expect(next).resolves.toMatchObject({ value: { type: 'event', event } })
    abort.abort()
    await iterator.next()
  })

  it('does not notify for history pages or an invalid subagent address', async () => {
    const { ctx, history, pages, session } = await harness()
    const opened = vi.fn()
    ctx.on('api-session/view-opened', opened)
    await pages.events({ address: { kind: 'session', sessionId: session.id }, throughSeq: -1 }, new AbortController().signal)
    const iterator = history.follow({ address: {
      kind: 'subagent', parentSessionId: SessionId('wrong-parent'), childSessionId: session.id, mode: 'unknown',
    } }, new AbortController().signal)[Symbol.asyncIterator]()
    await expect(iterator.next()).rejects.toThrow('subagent does not belong')
    expect(opened).not.toHaveBeenCalled()
  })
})
