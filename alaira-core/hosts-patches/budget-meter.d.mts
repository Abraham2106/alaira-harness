export const name: 'alaira-budget-meter'
export const inject: readonly ['agents']
/** Session-log source kind of the note. */
export const BUDGET_METER_SOURCE: 'alaira-budget-meter'
/** The only text this component adds. */
export function budgetMeterText(used: number, budget: number): string
/** `{ used, budget }` when `text` is exactly a note this plugin renders, otherwise `undefined`. */
export function parseBudgetMeterText(text: unknown): { readonly used: number, readonly budget: number } | undefined
/** Cordis plugin entry. `config` is exactly `{ sha256, inputTokenBudget }`, the digest of this file and a positive integer. */
export function apply(ctx: any, config: unknown): void
