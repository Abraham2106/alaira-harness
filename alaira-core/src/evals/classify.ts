import type { TaskResult } from '../tasks/types.ts'
import type { ExecutionOutcome } from './types.ts'

export interface Classification {
  readonly outcome: ExecutionOutcome
  readonly reason: string
}

/** Classify one deterministic verifier observation using the stable codes in evals-producto/03 §2. */
export function classifyResult(result: TaskResult): Classification {
  if (result.status === 'unsupported') return classification('infra_error', 'unsupported')
  if (result.status === 'error') {
    return result.checks.length === 0 && typeof result.detail === 'string' && result.detail.startsWith('Verifier child')
      ? classification('infra_error', 'verifier-child')
      : classification('fail', 'invalid-answer')
  }
  if (result.status === 'fail') return classification('fail', 'checks-failed')
  return classification('pass', 'checks-passed')
}

/** The campaign protocol accepts only the deterministic JSON parse error on a normalized text artifact. */
export function classifyInvalidJsonAnswer(result: TaskResult): 'invalid-answer' | undefined {
  if (result.status !== 'error' || typeof result.artifactHash !== 'string' || !/^[a-f0-9]{64}$/.test(result.artifactHash)) return
  const [check] = result.checks
  if (result.checks.length !== 1 || check?.id !== 'json.parse' || check.status !== 'error') return
  const { outcome, reason } = classifyResult(result)
  if (outcome === 'fail' && reason === 'invalid-answer') return reason
}

/** Classify a thrown evaluator error. Only timeout errors in the cause chain are task failures. */
export function classifyError(error: unknown): Classification {
  const chain = errorChain(error)
  if (chain.some(item => safeProperty(item, 'name') === 'TimeoutError')) {
    return classification('fail', 'turn-timeout')
  }
  if (chain.some(item => {
    const message = safeProperty(item, 'message')
    return typeof message === 'string' && message.startsWith('dsh-sdk: turn did not complete')
  })) {
    return classification('fail', 'turn-incomplete')
  }
  return classification('infra_error', 'evaluator-error')
}

function classification(outcome: ExecutionOutcome, reason: string): Classification {
  return Object.freeze({ outcome, reason })
}

function errorChain(error: unknown): readonly unknown[] {
  const chain: unknown[] = []
  const seen = new Set<unknown>()
  let current: unknown = error
  for (let depth = 0; depth < 8 && isObjectLike(current) && !seen.has(current); depth++) {
    seen.add(current)
    chain.push(current)
    current = safeProperty(current, 'cause')
  }
  return chain
}

function isObjectLike(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

function safeProperty(value: unknown, key: string): unknown {
  if (!isObjectLike(value)) return undefined
  try { return Reflect.get(value, key) } catch { return undefined }
}
