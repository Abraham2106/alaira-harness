import type { TaskDefinition, TaskResult } from './types.ts';
/**
 * Evaluate one artifact against a task's deterministic verifier.
 * Unsupported declarations and malformed artifacts produce `unsupported` and `error` respectively;
 * a verifier observation error is reported as `error`, never as a synthetic baseline.
 * @param definition Parsed task definition.
 * @param artifact Caller-supplied candidate output, treated as data only.
 * @returns Immutable synthetic result with no baseline claim.
 */
export declare function evaluateTask(definition: TaskDefinition, artifact: unknown): Promise<TaskResult>;
