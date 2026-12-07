// Use the provider deadline when supplied, otherwise space transient checks by at least 15 minutes.
export function rateLimitDeadline(receipt) {
  const at = Date.parse(receipt.at)
  const retry = receipt.retryAfterSeconds ?? 0
  if (!Number.isFinite(at) || !Number.isSafeInteger(retry) || retry < 0) throw new Error('invalid rate-limit receipt')
  return at + Math.max(900, retry)*1000
}
