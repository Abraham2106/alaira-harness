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

it.each(['clean', 'denied', 'audit-unavailable'] as const)(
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
