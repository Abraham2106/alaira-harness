/** The estimation port must provide a conservative upper bound for this model and request, including input and
 * output. Unknown input bounds are not treated as zero. A dispatch reserves the bound even if usage is lost.
 */
export function createGenerationEnvelope(cap, upperBound) {
  if (!Number.isSafeInteger(cap) || cap < 0) throw new RangeError('invalid token budget')
  let remaining = cap
  return {
    reserve(request) {
      const n = upperBound(request)
      if (!Number.isSafeInteger(n) || n <= 0 || n > remaining) return false
      remaining -= n
      return true
    },
    remaining: () => remaining,
  }
}
