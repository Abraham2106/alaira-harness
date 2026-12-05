import { s } from '../schema.ts'
import type { ModelMeteringEvidence } from '../tasks/ports.ts'

const natural = s.number().int().nonnegative().refine(Number.isSafeInteger, { message: 'expected safe integer' })
const nullableCount = s.custom((value): value is number | null =>
  value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0))
const finishReasons = ['stop', 'tool-calls', 'max-tokens', 'aborted', 'error'] as const
export const meteringEvidenceSchema = s.strictObject({
  attempts: s.array(s.strictObject({
    state: s.enum(['committed', 'interrupted', 'uncommitted']), turn: nullableCount, step: nullableCount,
    finishReason: s.custom((value): value is typeof finishReasons[number] | null =>
      value === null || finishReasons.some(reason => reason === value)),
    generationId: s.literal(null),
    uncachedInputTokens: nullableCount, outputTokens: nullableCount,
    cacheReadTokens: nullableCount, cacheWriteTokens: nullableCount, reportedTotalTokens: nullableCount,
  })),
  retriesStarted: natural, retryEvents: natural,
})

/** Check independent evidence against the subject's cost without filling missing buckets. */
export function reconcilesMetering(
  evidence: ModelMeteringEvidence, calls: number, total: number, complete: boolean,
  usage?: { readonly inputTokens: number; readonly outputTokens: number },
): boolean {
  let input = 0, output = 0
  if (evidence.attempts.length !== calls ||
      (complete && (calls === 0 || evidence.retryEvents !== 0 || evidence.retriesStarted !== 0))) return false
  for (const attempt of evidence.attempts) {
    const attemptInput = (attempt.uncachedInputTokens ?? 0) + (attempt.cacheReadTokens ?? 0) + (attempt.cacheWriteTokens ?? 0)
    const attemptOutput = attempt.outputTokens ?? 0
    if (complete && (attempt.state !== 'committed' || attempt.finishReason === 'aborted' || attempt.finishReason === 'error' ||
        attempt.finishReason === 'max-tokens' || attempt.uncachedInputTokens === null || attempt.outputTokens === null ||
        (attempt.reportedTotalTokens !== null && attempt.reportedTotalTokens !== attemptInput + attemptOutput))) return false
    input += attemptInput
    output += attemptOutput
  }
  return Number.isSafeInteger(input + output) && input + output === total &&
    (usage === undefined || (input === usage.inputTokens && output === usage.outputTokens))
}
