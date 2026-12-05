/** Bind userland execution to the evaluator's durable, OS-confined Docker queue. */
import type { EvaluationRuns } from './runs.ts'
import type { DockerEvaluationRunner } from './isolation.ts'
import type { UserlandIsolatedExecutor } from '../userland/isolated-execution.ts'

/**
 * Admit userland work to the same durable queue as evaluation.
 * @param currentRuns Resolve the live queue; undefined means the owner has closed it.
 * @param runner The host-configured OS-confined Docker runner.
 * @param signal The host's cancellation signal when a call supplies none.
 * @returns An executor that only admits its own intent and awaits observed cleanup.
 */
export function createDockerUserlandExecutor(
  currentRuns: () => EvaluationRuns | undefined,
  runner: DockerEvaluationRunner,
  signal?: AbortSignal,
): UserlandIsolatedExecutor {
  return async ({ kind, script, timeoutMs, signal: callSignal }) => {
    const runs = currentRuns()
    if (!runs) throw new Error('userland isolation: evaluation runs are closed')
    const intent = runs.enqueue(`alaira-userland-${kind}@1`, script, 'user')
    const lease = runs.claim(intent.id)
    if (!lease) {
      runs.cancelQueued(intent.id)
      return { status: 'unsupported', stdout: '', exitCode: null, cleanupConfirmed: true }
    }
    return await runs.execute(lease, script, runner, callSignal ?? signal, timeoutMs)
  }
}
