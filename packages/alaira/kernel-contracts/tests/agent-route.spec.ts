/** Synthetic runtime boundaries verify bridge ownership; no CLI, OS confinement or live parent is certified. */
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ResolvedSubagentStartRequest, SubagentActivation, SubagentActivationSpec, SubagentProvider } from '@deepseek-ai/dsh-subagent'
import type SubagentRuntime from '@deepseek-ai/dsh-subagent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { expect, it, vi } from 'vitest'
import Registry, { RoutedAgentDriver, type DriverId } from '../src/index.ts'

function fixture() {
  const release = vi.fn(() => Promise.resolve())
  const activation: SubagentActivation = {
    childId: brandString<SessionId>('synthetic-child'),
    name: 'synthetic-child',
    result: Promise.resolve({ output: [{ type: 'text', text: 'done' }], stopReason: 'completed' }),
    dispose: release,
  }
  const direct = vi.fn(() => Promise.reject(new Error('Raw provider start must not be called')))
  const provider: SubagentProvider = {
    name: 'fixture', capabilities: { agentOptions: false, agentPreset: false, outputSchema: false, depthLimit: false },
    inheritsParentContext: false, start: direct,
  }
  const lookup = vi.fn(() => provider), authorize = vi.fn(() => Promise.resolve())
  const start = vi.fn((_spec: SubagentActivationSpec) => Promise.resolve(activation))
  const runtime = { getProvider: lookup, startActivation: start } as unknown as Pick<SubagentRuntime, 'getProvider' | 'startActivation'>
  const id = brandString<DriverId>('agent:fixture')
  const driver = new RoutedAgentDriver({ apiVersion: 1, id, kind: 'agent', tools: 'none', implementation: { name: 'fixture', version: '1' } }, runtime, 'fixture', authorize)
  const request = { cwd: process.cwd(), prompt: [{ type: 'text', text: 'synthetic task' }], parent: {}, signal: new AbortController().signal } as ResolvedSubagentStartRequest
  return { driver, request, release, activation, direct, provider, lookup, start, authorize, id }
}

it('uses managed caller delivery, exact parent/cwd and capabilities without bypassing the runtime', async () => {
  const f = fixture(), run = await f.driver.start(f.request)
  expect(f.authorize).toHaveBeenCalledOnce()
  const submitted = f.start.mock.calls[0]?.[0]
  expect(submitted).toMatchObject({ provider: 'fixture', delivery: 'caller' })
  expect(submitted?.parent).toBe(f.request.parent)
  expect(submitted?.cwd).toBe(f.request.cwd)
  expect(submitted?.prompt).toBe(f.request.prompt)
  expect(f.direct).not.toHaveBeenCalled()
  expect(f.driver.capabilities).toEqual(f.provider.capabilities)
  expect(await run.result).toMatchObject({ stopReason: 'completed' })
  expect(f.release).not.toHaveBeenCalled()
  const first = run.dispose()
  expect(run.dispose()).toBe(first)
  await first; await f.driver.dispose()
  expect(f.release).toHaveBeenCalledOnce()
})

it('rejects host admission and pre-cancelled calls without starting an activation', async () => {
  const f = fixture()
  f.authorize.mockRejectedValue(new Error('No qualified confinement provider'))
  await expect(f.driver.start(f.request)).rejects.toThrow('qualified confinement')
  const caller = new AbortController(); caller.abort('private reason')
  await expect(f.driver.start({ ...f.request, signal: caller.signal })).rejects.toMatchObject({ code: 'ABORTED' })
  expect(f.start).not.toHaveBeenCalled()
  expect(f.authorize).toHaveBeenCalledOnce()
  await f.driver.dispose()
})

it('rechecks provider identity after asynchronous admission', async () => {
  const f = fixture(), barrier = Promise.withResolvers<undefined>()
  f.authorize.mockImplementation(() => barrier.promise)
  const pending = f.driver.start(f.request)
  await Promise.resolve()
  f.lookup.mockReturnValue({ ...f.provider })
  barrier.resolve(undefined)
  await expect(pending).rejects.toMatchObject({ code: 'UNAVAILABLE' })
  expect(f.start).not.toHaveBeenCalled()
  await f.driver.dispose()
})

it('joins startup racing cancellation and releases before rejecting publication', async () => {
  const f = fixture(), starting = Promise.withResolvers<SubagentActivation>(), entered = Promise.withResolvers<undefined>()
  f.start.mockImplementation(() => { entered.resolve(undefined); return starting.promise })
  const caller = new AbortController(), pending = f.driver.start({ ...f.request, signal: caller.signal })
  const rejected = expect(pending).rejects.toMatchObject({ code: 'ABORTED' })
  await entered.promise
  caller.abort(); starting.resolve(f.activation)
  await rejected
  expect(f.release).toHaveBeenCalledOnce()
  await f.driver.dispose()
})

it('retains failed cleanup when cancellation wins before publication', async () => {
  const f = fixture(), starting = Promise.withResolvers<SubagentActivation>(), entered = Promise.withResolvers<undefined>()
  f.release.mockRejectedValue(new Error('Unconfirmed release'))
  f.start.mockImplementation(() => { entered.resolve(undefined); return starting.promise })
  const caller = new AbortController(), pending = f.driver.start({ ...f.request, signal: caller.signal })
  const rejected = expect(pending).rejects.toThrow('Unconfirmed release')
  await entered.promise
  caller.abort(); starting.resolve(f.activation)
  await rejected
  const closed = f.driver.dispose()
  await expect(closed).rejects.toThrow('cleanup failed')
  expect(f.driver.dispose()).toBe(closed)
})

it('keeps a failed published owner reserved in the driver registry', async () => {
  const f = fixture(), ctx = new Context()
  await ctx.plugin(Registry)
  const remove = ctx.alairaDrivers.registerAgent(f.driver)
  await f.driver.start(f.request)
  f.release.mockRejectedValue(new Error('Unconfirmed release'))
  await expect(remove()).rejects.toThrow('cleanup failed')
  expect(ctx.alairaDrivers.list()).toMatchObject([{ disposing: true }])
  expect(() => ctx.alairaDrivers.agent(f.id)).toThrow('unavailable')
  await ctx.fiber.dispose()
})

it('blocks new starts synchronously once disposal is requested', async () => {
  const f = fixture(), closed = f.driver.dispose()
  await expect(f.driver.start(f.request)).rejects.toMatchObject({ code: 'UNAVAILABLE' })
  await closed
  expect(f.start).not.toHaveBeenCalled()
})
