/** Projection-opening observers must not delay or invalidate Session reads. */
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import { modelSelectionProjectionDefinition } from '@deepseek-ai/dsh-agent'
import SessionStore from '@deepseek-ai/dsh-session-store'
import { createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { type SessionId } from '@deepseek-ai/dsh-session'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createSessionTestController, installSessionReadTestServices } from './test-remote.ts'

async function harness() {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(AgentRegistry)
  await installSessionReadTestServices(ctx)
  ctx.sessionProjections.register(modelSelectionProjectionDefinition)
  onTestFinished(() => ctx.fiber.dispose())
  const controller = await createSessionTestController(ctx, {
    cwd: '/workspace', defaultModelSelection: () => ({ provider: 'local', model: 'downloaded-model' }),
  })
  const session = await createLiveSession(ctx, { id: brandString<SessionId>('view-target'), meta: { cwd: '/workspace' } })
  return { ctx, controller, session }
}

describe('Session view opening', () => {
  it('notifies each projection reopening without awaiting observers', async () => {
    const { ctx, controller, session } = await harness()
    const selected = { provider: 'local', model: 'downloaded-model' }
    session.append('model/selection', selected)
    const unfinished = Promise.withResolvers<undefined>()
    onTestFinished(() => unfinished.resolve(undefined))
    const opened = vi.fn(() => unfinished.promise)
    ctx.on('api-session/view-opened', opened)
    for (let opening = 1; opening <= 2; opening++) {
      const snapshot = await controller.projections({ sessionId: session.id }, new AbortController().signal)
      expect(snapshot).toMatchObject({ kind: 'sequenced' })
      expect(opened).toHaveBeenCalledTimes(opening)
      expect(opened).toHaveBeenLastCalledWith({ kind: 'session', sessionId: session.id }, {
        asOfSeq: snapshot?.kind === 'sequenced' ? snapshot.asOfSeq : undefined,
        values: expect.objectContaining({ modelSelection: { lastUsed: null, next: selected } }),
      })
    }
  })

  it('contains observer failures and continues projection reads', async () => {
    const { ctx, controller, session } = await harness()
    const warning = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    ctx.on('api-session/view-opened', () => { throw new Error('sync observer failed') })
    ctx.on('api-session/view-opened', async () => { throw new Error('async observer failed') })
    const succeeding = vi.fn()
    ctx.on('api-session/view-opened', succeeding)
    await expect(controller.projections({ sessionId: session.id }, new AbortController().signal))
      .resolves.toMatchObject({ kind: 'sequenced' })
    expect(succeeding).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(warning).toHaveBeenCalledWith(expect.stringContaining('view-opened observer failed')))
  })

  it('does not notify for an absent Session', async () => {
    const { ctx, controller } = await harness()
    const opened = vi.fn()
    ctx.on('api-session/view-opened', opened)
    await controller.projections({ sessionId: brandString<SessionId>('missing-session') }, new AbortController().signal)
    expect(opened).not.toHaveBeenCalled()
  })
})
