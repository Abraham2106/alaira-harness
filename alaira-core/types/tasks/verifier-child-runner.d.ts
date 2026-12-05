import type { TaskDefinition, TaskResult } from './types.ts';
export interface VerifierChildRunnerOptions {
    readonly childModule?: string;
    readonly timeoutMs?: number;
    /** Trusted host clock; defaults to the monotonic clock. */
    readonly monotonicNow?: () => number;
    /** When supplied, cancellation stops this owned child and waits for its close; absent uses only the deadline. */
    readonly signal?: AbortSignal;
}
/** Environment safe for the verifier child: no secret-like names or Docker socket configuration. */
export declare function buildVerifierChildEnv(source?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
/**
 * Run deterministic verification in a child Node process.
 * Non-zero exit, timeout, cancellation, IPC failure or malformed payload fails closed with `error`.
 * A result is valid only after successful native close; failed cleanup remains awaited.
 */
export declare function evaluateTaskInVerifierChild(definition: TaskDefinition, artifact: unknown, options?: VerifierChildRunnerOptions): Promise<TaskResult>;
