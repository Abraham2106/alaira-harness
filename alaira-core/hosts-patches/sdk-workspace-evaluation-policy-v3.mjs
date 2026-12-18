// Trusted host overlay, revision v3 (2026-12-18). The workspace checks are v2's, unchanged. v3 adds an optional
// per-evaluation input-token budget (config.inputTokenBudget): once the evaluation's metered input tokens pass it, the
// next model request is not dispatched. The Agent is cancelled from `agent/request`, before the stream opens, so the
// turn ends aborted with hook reason `task-token-budget` and no model attempt, and the policy audit still reconciles.
// The audit snapshot then carries `budgetStopped: true`, the only way the audited SDK server accepts that terminal.
// v1 and v2 stay in their files for old receipts; this bridge is selected only for campaigns that set a budget.
import { randomUUID } from 'node:crypto'

export const name = 'alaira-sdk-workspace-evaluation-policy'
export const revision = 'v3'
export const inject = ['alairaToolPolicy']

/** Hook cancellation reason of an evaluation turn stopped at its input-token budget. */
export const TOKEN_BUDGET_STOP = 'task-token-budget'

const PATH_KEYS = ['file_path', 'path', 'pattern', 'include']

/** A relative path or glob that cannot name anything outside the session workspace. */
export function isWorkspaceRelative(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 1024 || value.includes('\0')) return false
  if (value.startsWith('/') || value.startsWith('\\') || value.startsWith('~') || /^[A-Za-z]:/.test(value)) return false
  return !value.split(/[\\/]+/).includes('..')
}

/**
 * Decide one classified call. Read-only and workspace-write calls are allowed when every path-like argument is
 * workspace-relative; anything else is denied and the audit records the denial.
 */
export function authorizeWorkspaceCall(execution, effect) {
  if (effect !== 'read-only' && effect !== 'workspace-write') return false
  if (execution.parent !== undefined || execution.signal?.aborted) return false
  const args = execution.arguments
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return false
  for (const key of PATH_KEYS) {
    if (key === 'pattern' && execution.name === 'grep') continue
    if (Object.hasOwn(args, key) && !isWorkspaceRelative(args[key])) return false
  }
  return true
}

/** Input tokens of one call as metered by the provider: uncached, cache read and cache write; a non-count adds nothing. */
export function meteredInput(usage) {
  const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0
  return count(usage?.inputTokens) + count(usage?.cacheReadTokens) + count(usage?.cacheWriteTokens)
}

export function apply(ctx, config = {}) {
  const budget = config?.inputTokenBudget
  if (budget !== undefined && (!Number.isSafeInteger(budget) || budget < 1)) {
    throw new Error('alaira-sdk-workspace-evaluation-policy: inputTokenBudget must be a positive integer')
  }
  const lifetime = new AbortController()
  ctx.effect(() => () => lifetime.abort())
  /** Meters of admitted evaluations, by session id. A stream without a usage report adds nothing: a lower bound. */
  const meters = new Map()
  if (budget !== undefined) {
    ctx.on('agent/request', async ({ agent, signal }, next) => {
      const meter = meters.get(agent.session.id)
      if (meter !== undefined && meter.input > budget) {
        meter.stopped = true
        agent.cancel({ kind: 'hook', reason: TOKEN_BUDGET_STOP })
        signal.throwIfAborted()
        throw new Error('evaluation input-token budget reached')
      }
      return next()
    })
    ctx.inject(['llm'], (scoped) => {
      scoped.on('llm/stream', (request, next) => meterStream(next))
    })
  }
  async function* meterStream(next) {
    const agent = ctx.get('agents')?.currentInitiator()
    const meter = agent === undefined ? undefined : meters.get(agent.session.id)
    if (meter === undefined) {
      yield* next()
      return
    }
    // Usage chunks are snapshots: the last one is the call's total.
    let usage
    try {
      for await (const chunk of next()) {
        if (chunk.type === 'usage') usage = chunk.usage
        yield chunk
      }
    } finally {
      if (usage !== undefined) meter.input += meteredInput(usage)
    }
  }
  ctx.provide('sdkEvaluationPolicy', {
    async admit(agent) {
      const lease = await ctx.alairaToolPolicy.admitEvaluation(agent, {
        actor: 'sdk-evaluation-' + randomUUID(),
        origin: 'evaluation',
        signal: lifetime.signal,
        alive: () => !lifetime.signal.aborted,
        authorize: async (execution, effect) => authorizeWorkspaceCall(execution, effect),
      })
      if (budget === undefined) return lease
      const session = agent.session.id
      const meter = { input: 0, stopped: false }
      meters.set(session, meter)
      return {
        async readAudit() {
          const snapshot = await lease.readAudit()
          return snapshot !== undefined && meter.stopped ? Object.freeze({ ...snapshot, budgetStopped: true }) : snapshot
        },
        revoke() {
          meters.delete(session)
          lease.revoke()
        },
        inputTokenBudget: budget,
      }
    },
  })
}
