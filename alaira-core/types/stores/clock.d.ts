/** Time and identifiers as injectable ports (ADR-D5), so campaigns and tests are reproducible. System implementations: `system-clock.ts`. */
export interface Clock {
    /** Current time as an ISO-8601 UTC string. */
    now(): string;
}
export interface IdSource {
    /** A new unique identifier. */
    next(): string;
}
/** Fixed-step clock for tests: starts at `start` and advances `stepMs` per call. */
export declare function steppingClock(start: string, stepMs?: number): Clock;
/** Sequential identifiers for tests: `<prefix>-1`, `<prefix>-2`, … */
export declare function sequentialIds(prefix: string): IdSource;
