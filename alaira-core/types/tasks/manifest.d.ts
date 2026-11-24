import type { TaskDefinition, TaskLimits } from './types.ts';
/** Stable identity written into every task manifest. */
export declare const TASK_SUITE = "alaira-task-suite";
/** Default artifact ceilings; manifests may tighten but not exceed the hard caps. */
export declare const DEFAULT_LIMITS: TaskLimits;
/**
 * Parse and validate one task manifest.
 * @param raw JSON value read from a task file or supplied by a caller.
 * @param source File name used in diagnostics.
 * @returns Normalized definition with manifest and input hashes.
 */
export declare function parseTaskManifest(raw: unknown, source?: string): TaskDefinition;
