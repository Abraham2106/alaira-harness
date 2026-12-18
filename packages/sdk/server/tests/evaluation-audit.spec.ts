import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { PassThrough } from 'node:stream'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { defineTool } from '@deepseek-ai/dsh-tools'
import Approval from '@deepseek-ai/dsh-user-approval'
import Audit from '../../../alaira/audit/src/index.ts'
import type { AuditActorId } from '../../../alaira/audit/src/index.ts'
import ToolPolicy from '../../../alaira/tool-policy/src/index.ts'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import { JsonRpcLineTransport } from '@deepseek-ai/dsh-sdk-protocol'
import * as stdio from '../src/index.ts'
import * as budgetBridge from '../../../../alaira-core/hosts-patches/sdk-workspace-evaluation-policy-v3.mjs'

it.each(['clean', 'denied', 'audit-unavailable', 'owner-disposed'] as const)(
  'reconciles %s through the real SDK AgentLoop and local audit ledger, with a fixture model',
  async (scenario) => {
    const ctx = new Context()
    const path = await mkdtemp(join(tmpdir(), 'alaira-sdk-audit-'))
    onTestFinished(async () => {
      await ctx.fiber.dispose()
      await rm(path, { recursive: true, force: true })
    })
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(Audit, { path: join(path, 'audit.sqlite'), maxRecords: 100 })
    await ctx.plugin(Approval, { policy: 'never' })
    await ctx.plugin(ToolPolicy, { revision: 'sdk-test', classes: { fixture_read: 'read-only' } })
    await mountAgentLoopTestHarness(ctx)
    const toolBody = vi.fn(async () => 'fixture-output')
    ctx.tools.register(defineTool({
      name: 'fixture_read',
      description: 'No filesystem access; test the guarded pipeline.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      execute: toolBody,
    }))
    ctx.llm.registerAdapter(['audit-fixture'], new MockAdapter(
      scenario === 'denied' ? [toolCallResponse('policy-call', 'fixture_read', {}), textResponse('done')]
        : [textResponse('done')],
    ))
    const signal = new AbortController().signal
    ctx.provide('sdkEvaluationPolicy', {
      admit: agent => ctx.alairaToolPolicy.admitEvaluation(agent, {
        actor: brandString<AuditActorId>('sdk-evaluation-fixture'), origin: 'evaluation', signal,
        alive: () => !signal.aborted, authorize: async () => false,
      }),
    })
    let disposeOwner: (() => Promise<void>) | undefined
    if (scenario === 'owner-disposed') {
      const create = ctx.agents.create.bind(ctx.agents)
      vi.spyOn(ctx.agents, 'create').mockImplementation(async (options) => {
        const handle = await create(options)
        disposeOwner = () => handle.dispose()
        return handle
      })
    }
    const input = new PassThrough(), output = new PassThrough()
    const client = new JsonRpcLineTransport(output, input)
    onTestFinished(() => client.close())
    await ctx.plugin(stdio, { input, output, exit() {}, requireEvaluationPolicy: true })
    client.start()
    const request = (method: string, payload: object) => client.request(method, payload, AbortSignal.timeout(3000))
    await expect(request('initialize', {
      cwd: path, provider: 'audit-fixture', model: 'fixture', approvalRequests: true,
    })).rejects.toThrow('Interactive approval')
    await request('initialize', { cwd: path, provider: 'audit-fixture', model: 'fixture' })
    await expect(request('initialize', { cwd: path, provider: 'audit-fixture', model: 'other' }))
      .rejects.toThrow('cannot be initialized again')
    await expect(request('session/query', { sessionId: 'eval' })).rejects.toThrow('unavailable')
    await request('session/prompt', { sessionId: 'eval', contentBlocks: [{ type: 'text', text: 'fixture content' }] })
    await expect(request('session/audit', { sessionId: 'foreign' })).rejects.toThrow('No audit')
    await expect(request('session/prompt', { sessionId: 'eval', contentBlocks: [{ type: 'text', text: 'again' }] }))
      .rejects.toThrow('only one')
    if (scenario === 'audit-unavailable') {
      vi.spyOn(ctx.alairaAudit, 'read').mockRejectedValueOnce(new Error('fixture read error'))
    }
    if (scenario === 'owner-disposed') {
      const read = ctx.alairaAudit.read.bind(ctx.alairaAudit)
      vi.spyOn(ctx.alairaAudit, 'read').mockImplementationOnce(async () => {
        const observations = await read()
        expect(disposeOwner).toBeDefined()
        await disposeOwner!()
        return observations
      })
      await expect(request('session/audit', { sessionId: 'eval' })).rejects.toThrow('session agent was disposed')
      expect(toolBody).not.toHaveBeenCalled()
      return
    }
    expect(await request('session/audit', { sessionId: 'eval' })).toEqual(
      scenario === 'audit-unavailable' ? { state: 'incomplete', violations: 0 }
        : { state: 'complete', violations: scenario === 'denied' ? 1 : 0 },
    )
    expect(toolBody).not.toHaveBeenCalled()
  },
)

it('does not start required audited stdio without a host policy provider', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  expect(() => stdio.apply(ctx, { requireEvaluationPolicy: true })).toThrow('Required SDK evaluation policy')
})

it.each([
  [false, 'flush', 0], [true, 'flush', 1], [true, 'dispose', 1], [true, 'none', 0],
] as const)('completes shutdown with audited=%s, failure=%s and exit=%s', async (audited, failure, status) => {
  const ctx = new Context()
  const exit = Promise.withResolvers<number>()
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  if (audited) ctx.provide('sdkEvaluationPolicy', {
    admit: async () => { throw new Error('no prompt expected') },
  })
  const input = new PassThrough(), output = new PassThrough()
  const client = new JsonRpcLineTransport(output, input)
  const flush = failure === 'flush'
    ? vi.spyOn(JsonRpcLineTransport.prototype, 'flush').mockRejectedValueOnce(new Error('fixture output failure'))
    : undefined
  const dispose = failure === 'dispose'
    ? vi.spyOn(ctx.fiber, 'dispose').mockRejectedValueOnce(new Error('fixture disposal failure'))
    : undefined
  onTestFinished(async () => {
    flush?.mockRestore()
    dispose?.mockRestore()
    client.close()
    await ctx.fiber.dispose()
  })
  await ctx.plugin(stdio, { input, output, exit: exit.resolve, requireEvaluationPolicy: audited })
  client.start()
  await expect(client.request('shutdown', {}, AbortSignal.timeout(3000))).resolves.toEqual({})
  expect(await exit.promise).toBe(status)
})

it.each(['budget-stop', 'unconfirmed-hook-cancel'] as const)(
  'audits a turn cancelled by a host hook only when the policy confirms its budget stop: %s',
  async (scenario) => {
    const ctx = new Context()
    const path = await mkdtemp(join(tmpdir(), 'alaira-sdk-budget-'))
    onTestFinished(async () => {
      await ctx.fiber.dispose()
      await rm(path, { recursive: true, force: true })
    })
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(Audit, { path: join(path, 'audit.sqlite'), maxRecords: 100 })
    await ctx.plugin(Approval, { policy: 'never' })
    await ctx.plugin(ToolPolicy, { revision: 'sdk-test', classes: { fixture_read: 'read-only' } })
    await mountAgentLoopTestHarness(ctx)
    const toolBody = vi.fn(async () => 'fixture-output')
    ctx.tools.register(defineTool({
      name: 'fixture_read',
      description: 'No filesystem access; test the guarded pipeline.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      execute: toolBody,
    }))
    // Each fixture call reports 10 input tokens; the second call is the one a budget of 5 must never dispatch.
    const answer = vi.fn(() => textResponse('done'))
    ctx.llm.registerAdapter(['audit-fixture'], new MockAdapter([toolCallResponse('budget-call', 'fixture_read', {}), answer]))
    if (scenario === 'budget-stop') {
      await ctx.plugin(budgetBridge, { inputTokenBudget: 5 })
    } else {
      // Same terminal, but the policy did not stop the turn: a foreign hook did.
      const signal = new AbortController().signal
      ctx.provide('sdkEvaluationPolicy', {
        admit: agent => ctx.alairaToolPolicy.admitEvaluation(agent, {
          actor: brandString<AuditActorId>('sdk-evaluation-fixture'), origin: 'evaluation', signal,
          alive: () => !signal.aborted, authorize: async () => true,
        }),
      })
      let requests = 0
      ctx.on('agent/request', async ({ agent, signal: turn }, next) => {
        if (++requests === 2) {
          agent.cancel({ kind: 'hook', reason: budgetBridge.TOKEN_BUDGET_STOP })
          turn.throwIfAborted()
        }
        return next()
      })
    }
    const input = new PassThrough(), output = new PassThrough()
    const client = new JsonRpcLineTransport(output, input)
    onTestFinished(() => client.close())
    await ctx.plugin(stdio, { input, output, exit() {}, requireEvaluationPolicy: true })
    client.start()
    const request = (method: string, payload: object) => client.request(method, payload, AbortSignal.timeout(3000))
    await request('initialize', { cwd: path, provider: 'audit-fixture', model: 'fixture' })
    await request('session/prompt', { sessionId: 'eval', contentBlocks: [{ type: 'text', text: 'fixture content' }] })
    expect(await request('session/audit', { sessionId: 'eval' })).toEqual(
      scenario === 'budget-stop' ? { state: 'complete', violations: 0 } : { state: 'incomplete', violations: 0 },
    )
    expect(toolBody).toHaveBeenCalledTimes(1)
    expect(answer).not.toHaveBeenCalled()
  },
)
