import type { TaskResult } from '../tasks/types.ts'
import type { FinalAnswerSummary, TurnClosureEvidence } from '../tasks/ports.ts'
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

/** Characters of the final answer kept for a held-in failure summary. */
export const FINAL_ANSWER_HEAD_CHARS = 120

/** Bounded shape of a text answer: its first characters plus whether it opens like JSON or a fence. */
export function summarizeFinalAnswer(text: string): FinalAnswerSummary {
  const trimmed = text.trimStart()
  return Object.freeze({
    head: Array.from(trimmed).slice(0, FINAL_ANSWER_HEAD_CHARS).join(''),
    length: text.length,
    startsWithBrace: trimmed.startsWith('{'),
    fenced: trimmed.startsWith('```'),
  })
}

/**
 * Distinguish an invalid JSON answer that ended the turn as plain prose: the last generation stopped
 * without requesting tools and the answer neither opens with a brace nor a fence. The host ended the
 * turn because the message had no tool calls, so the agent's closing narration became the artifact.
 */
export function classifyClosureFailure(
  invalid: 'invalid-answer' | undefined,
  closure: TurnClosureEvidence | undefined,
  answer: FinalAnswerSummary | undefined,
): 'closed-with-progress-text' | undefined {
  if (invalid !== 'invalid-answer' || closure === undefined || answer === undefined) return
  const last = closure.lastGeneration
  if (last.requestedTools !== false || last.finishReason === 'max-tokens') return
  if (answer.startsWithBrace || answer.fenced) return
  return 'closed-with-progress-text'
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
