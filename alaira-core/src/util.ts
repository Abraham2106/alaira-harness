/** Value helpers shared by core modules. */

/**
 * Freeze a value and everything reachable from its own enumerable properties, iteratively and once per object.
 * Abort signals are left untouched because freezing them would break their event dispatch.
 * @param value - value to freeze in place.
 * @returns the same value.
 */
export function deepFreeze<T>(value: T): T {
  const seen = new WeakSet<object>()
  const pending: unknown[] = [value]
  while (pending.length > 0) {
    const node = pending.pop()
    if (node === null || typeof node !== 'object') continue
    if (node instanceof AbortSignal || seen.has(node)) continue
    seen.add(node)
    Object.freeze(node)
    for (const key of Object.keys(node)) pending.push((node as Record<string, unknown>)[key])
  }
  return value
}

export function plainObject(value: unknown, keys: readonly string[], path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) {
    throw new Error(`${path}: expected plain object`)
  }
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Error(`${path}.${key}: unsupported field`)
  return value as Record<string, unknown>
}
