/** Time and identifiers as injectable ports (ADR-D5), so campaigns and tests are reproducible. System implementations: `system-clock.ts`. */
export interface Clock {
  /** Current time as an ISO-8601 UTC string. */
  now(): string
}

export interface IdSource {
  /** A new unique identifier. */
  next(): string
}

/** Fixed-step clock for tests: starts at `start` and advances `stepMs` per call. */
export function steppingClock(start: string, stepMs = 1000): Clock {
  let current = Date.parse(start)
  if (Number.isNaN(current)) throw new Error('clock: invalid start')
  return { now() { const value = new Date(current).toISOString(); current += stepMs; return value } }
}

/** Sequential identifiers for tests: `<prefix>-1`, `<prefix>-2`, … */
export function sequentialIds(prefix: string): IdSource {
  let counter = 0
  return { next: () => `${prefix}-${++counter}` }
}
