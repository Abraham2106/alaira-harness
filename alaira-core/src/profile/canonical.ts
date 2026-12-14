function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue)
  if (!value || typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  if (Object.getPrototypeOf(record) !== Object.prototype && Object.getPrototypeOf(record) !== null) return value
  const sorted: Record<string, unknown> = Object.create(null) as Record<string, unknown>
  for (const key of Object.keys(record).sort()) sorted[key] = canonicalValue(record[key])
  return sorted
}

/** Sort plain record keys for profile and manifest identity, preserving array order. */
export function stringifyProfile(value: unknown): string {
  return JSON.stringify(canonicalValue(value))
}
