/** Provider rate-limit classification, from the provider's own 429 response. */
export type RateLimitKind = 'daily' | 'transient'

const HOUR_MS = 3_600_000

/**
 * 'daily' when the body names a per-day quota or the reset header lies more than an hour ahead; otherwise 'transient'
 * (per-minute limits, shared upstream pools). A daily limit waits for the reset; a transient one retries in minutes.
 */
export function classifyRateLimit(body: string, headers: Readonly<Record<string, string | undefined>>, now = Date.now()): RateLimitKind {
  if (/per-day|free-models-per-day|daily/i.test(body)) return 'daily'
  const reset = Number(headers['x-ratelimit-reset'])
  if (Number.isFinite(reset) && reset > 0) {
    const resetMs = reset < 1e12 ? reset * 1000 : reset
    if (resetMs - now > HOUR_MS) return 'daily'
  }
  return 'transient'
}

/** A date or delta-seconds header; keep only the numeric result, never the body. */
export function retryAfterSeconds(header: string | null, now = Date.now()): number | undefined {
  if (header === null) return undefined
  const value = /^\d+$/.test(header) ? Number(header) : Math.ceil((Date.parse(header) - now) / 1000)
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined
}
