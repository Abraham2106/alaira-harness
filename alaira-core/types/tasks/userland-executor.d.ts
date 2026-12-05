/** Bind userland execution to the evaluator's durable, OS-confined Docker queue. */
import type { EvaluationRuns } from './runs.ts';
import type { DockerEvaluationRunner } from './isolation.ts';
import type { UserlandIsolatedExecutor } from '../userland/isolated-execution.ts';
/**
 * Admit userland work to the same durable queue as evaluation.
 * @param currentRuns Resolve the live queue; undefined means the owner has closed it.
 * @param runner The host-configured OS-confined Docker runner.
 * @param signal The host's cancellation signal when a call supplies none.
 * @returns An executor that only admits its own intent and awaits observed cleanup.
 */
export declare function createDockerUserlandExecutor(currentRuns: () => EvaluationRuns | undefined, runner: DockerEvaluationRunner, signal?: AbortSignal): UserlandIsolatedExecutor;
