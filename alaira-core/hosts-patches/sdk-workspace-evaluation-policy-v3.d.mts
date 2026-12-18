export const name: 'alaira-sdk-workspace-evaluation-policy'
export const revision: 'v3'
export const inject: readonly ['alairaToolPolicy']
/** Hook cancellation reason of an evaluation turn stopped at its input-token budget. */
export const TOKEN_BUDGET_STOP: 'task-token-budget'
export function isWorkspaceRelative(value: unknown): boolean
export function authorizeWorkspaceCall(execution: {
  readonly name?: string
  readonly arguments: unknown
  readonly parent?: unknown
  readonly signal?: AbortSignal
}, effect: string): boolean
export function meteredInput(usage: {
  readonly inputTokens?: unknown
  readonly cacheReadTokens?: unknown
  readonly cacheWriteTokens?: unknown
} | undefined): number
/** Cordis plugin entry; `ctx` has `alairaToolPolicy` injected. `config.inputTokenBudget`, when set, is a positive integer. */
export function apply(ctx: any, config?: unknown): void
