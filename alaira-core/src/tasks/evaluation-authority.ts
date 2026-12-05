import { performance } from 'node:perf_hooks'
import type { EvaluationAuthorityPort } from './ports.ts'

/** A timer requests cancellation; monotonic boundary checks decide whether work may still be committed. */
export function evaluationFence(
  authority: Pick<EvaluationAuthorityPort, 'signal' | 'alive'>,
  timeoutMs: number,
  now = () => performance.now(),
): { signal: AbortSignal; assertLive: () => void } {
  const deadline = now() + timeoutMs
  const signal = AbortSignal.any([authority.signal, AbortSignal.timeout(timeoutMs)])
  const assertLive = () => {
    signal.throwIfAborted()
    if (now() >= deadline) throw new DOMException('Evaluation deadline elapsed', 'TimeoutError')
    if (!authority.alive()) throw new Error('Evaluation authority was revoked')
  }
  return { signal, assertLive }
}
