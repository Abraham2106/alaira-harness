export interface Count { readonly passed: number, readonly total: number }
export interface Report {
  readonly node: string
  readonly git: { readonly branch: string, readonly head: string, readonly commits: number, readonly dirty: readonly string[] }
  readonly n0: Count
  readonly n1: Count & { readonly failed: number, readonly skipped: number }
  readonly n3: Count
  readonly problems: readonly string[]
}
export function assertNode24(version?: string): void
export function aiTrailers(message: string): string[]
export function percentages(text: string): string[]
export function tapCounts(output: string): { total: number, passed: number, failed: number, skipped: number }
export function formatReport(report: Report): string
