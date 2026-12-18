/** Workspace evaluation policy v3: v2's checks plus a host-enforced input-token budget. A fake plugin context only. */
import { expect, it } from '../harness.ts'

const v3 = await import('../../hosts-patches/sdk-workspace-evaluation-policy-v3.mjs')
const v2 = await import('../../hosts-patches/sdk-workspace-evaluation-policy-v2.mjs')

type Hook = (...args: any[]) => any
const reconciled = { state: 'reconciled', violations: 0, completedModelStreams: 1, settledTools: 1 }

function host(config?: object) {
  const hooks = new Map<string, Hook>()
  let policy: any, initiator: any, revoked = 0
  const ctx = {
    effect() {},
    on(name: string, fn: Hook) { hooks.set(name, fn) },
    inject(_deps: string[], fn: Hook) { fn({ on: (name: string, hook: Hook) => hooks.set(name, hook) }) },
    provide(name: string, value: unknown) { if (name === 'sdkEvaluationPolicy') policy = value },
    get(name: string) { return name === 'agents' ? { currentInitiator: () => initiator } : undefined },
    alairaToolPolicy: { async admitEvaluation() { return { readAudit: async () => reconciled, revoke() { revoked++ } } } },
  }
  v3.apply(ctx, config)
  const controller = new AbortController()
  const cancelled: unknown[] = []
  const agent = { session: { id: 'evaluation' }, cancel(cause: unknown) { cancelled.push(cause); controller.abort(cause) } }
  const stream = async (usage: object | undefined) => {
    initiator = agent
    const source = async function* () {
      if (usage !== undefined) yield { type: 'usage', usage }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
    for await (const _chunk of hooks.get('llm/stream')!({}, source)) { /* drain */ }
  }
  const request = () => hooks.get('agent/request')!({ agent, signal: controller.signal }, async () => 'dispatched')
  return { hooks, policy, agent, cancelled, stream, request, revoked: () => revoked }
}

it('keeps v2 workspace checks and adds no hook without a budget', async () => {
  for (const [args, effect] of [[{ file_path: 'a.txt' }, 'read-only'], [{ file_path: '../x' }, 'read-only'], [{ pattern: '[a-z]+' }, 'read-only']] as const) {
    const call = { name: 'grep', arguments: args, signal: new AbortController().signal }
    expect(v3.authorizeWorkspaceCall(call, effect)).toBe(v2.authorizeWorkspaceCall(call, effect))
  }
  const plain = host()
  expect(plain.hooks.size).toBe(0)
  const lease = await plain.policy.admit(plain.agent)
  expect(lease.inputTokenBudget).toBeUndefined()
  expect(await lease.readAudit()).toBe(reconciled)
  for (const invalid of [0, -1, 1.5, '10']) expect(() => host({ inputTokenBudget: invalid })).toThrow('inputTokenBudget')
})

it('cancels the evaluation before the request that would pass its budget and reports it in the audit', async () => {
  const run = host({ inputTokenBudget: 10 })
  const lease = await run.policy.admit(run.agent)
  expect(lease.inputTokenBudget).toBe(10)
  await run.stream({ inputTokens: 6, outputTokens: 2 })
  expect(await run.request()).toBe('dispatched')
  // 6 + 3 uncached, cache read and cache write: 12 metered input tokens, past 10.
  await run.stream({ inputTokens: 3, outputTokens: 1, cacheReadTokens: 2, cacheWriteTokens: 1 })
  // The turn is aborted with the hook cause before `next` dispatches the request.
  expect(await run.request().then(() => 'dispatched', (reason: unknown) => reason)).toEqual({ kind: 'hook', reason: v3.TOKEN_BUDGET_STOP })
  expect(run.cancelled).toEqual([{ kind: 'hook', reason: 'task-token-budget' }])
  expect(await lease.readAudit()).toEqual({ ...reconciled, budgetStopped: true })
  lease.revoke()
  expect(run.revoked()).toBe(1)
})

it('counts only reported usage, so a stream without usage never triggers the stop', async () => {
  const run = host({ inputTokenBudget: 1 })
  await run.policy.admit(run.agent)
  await run.stream(undefined)
  expect(await run.request()).toBe('dispatched')
  expect(v3.meteredInput({ inputTokens: -4, cacheReadTokens: 1.5, cacheWriteTokens: 2 })).toBe(2)
})
