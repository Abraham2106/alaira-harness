export const name: 'alaira-exit-check'
export const inject: readonly ['agents']
/** Session-log source kind of the reminder. */
export const EXIT_CHECK_SOURCE: 'alaira-exit-check'
/** The only text this component adds. */
export const EXIT_CHECK_TEXT: string
/** Cordis plugin entry. `config` is `{ sha256 }` (the digest of this file), optionally with a positive `inputTokenBudget`. */
export function apply(ctx: any, config: unknown): void
