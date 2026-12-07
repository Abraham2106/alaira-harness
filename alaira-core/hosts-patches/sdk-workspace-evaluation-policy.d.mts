export function isWorkspaceRelative(value: unknown): boolean
export function authorizeWorkspaceCall(execution: {
  readonly arguments: unknown
  readonly parent?: unknown
  readonly signal?: AbortSignal
}, effect: string): boolean
