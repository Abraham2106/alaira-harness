// Trusted host overlay, revision v2 (infrastructure fix, 2026-12-06). Evaluations may call the tools the deployment
// classified, and only on workspace-relative paths. v2 differs from v1 in one place: grep's `pattern` is a regular
// expression, not a path, so it is not path-checked; grep's `path` and `include` keep the v1 checks, and glob's
// `pattern` (a path glob) keeps them too. v1 stays in sdk-workspace-evaluation-policy.mjs for old receipts.
// The tool policy has already refused unclassified tools and any `process` or `network` effect for evaluation origin.
import { randomUUID } from 'node:crypto'

export const name = 'alaira-sdk-workspace-evaluation-policy'
export const revision = 'v2'
export const inject = ['alairaToolPolicy']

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

export function apply(ctx) {
  const lifetime = new AbortController()
  ctx.effect(() => () => lifetime.abort())
  ctx.provide('sdkEvaluationPolicy', {
    admit(agent) {
      return ctx.alairaToolPolicy.admitEvaluation(agent, {
        actor: 'sdk-evaluation-' + randomUUID(),
        origin: 'evaluation',
        signal: lifetime.signal,
        alive: () => !lifetime.signal.aborted,
        authorize: async (execution, effect) => authorizeWorkspaceCall(execution, effect),
      })
    },
  })
}
