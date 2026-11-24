/** Canonical JSON hashing makes manifests, inputs and artifacts reproducible across hosts. */
import { createHash } from 'node:crypto'
import { TaskSuiteError } from './error.ts'
import type { JsonValue } from './types.ts'

/**
 * Test whether a value is a non-array object.
 * @param value Untrusted JSON or runtime value.
 * @returns True for plain records.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
}

/**
 * Recursively sort object keys while preserving array order.
 * @param value JSON-compatible value.
 * @returns Value with deterministic key order.
 */
function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue)
  if (!isRecord(value)) return value
  const sorted: Record<string, unknown> = Object.create(null) as Record<string, unknown>
  for (const key of Object.keys(value).sort()) sorted[key] = canonicalValue(value[key])
  return sorted
}

/**
 * Serialize a JSON value with sorted object keys.
 * @param value JSON-compatible value.
 * @returns Canonical JSON text.
 */
export function stableStringify(value: unknown): string {
  if (!isJsonValue(value)) throw new TaskSuiteError('INVALID_MANIFEST', 'Value must be JSON data')
  return JSON.stringify(canonicalValue(value))
}

/**
 * Hash a JSON value with SHA-256 over its canonical form.
 * @param value JSON-compatible value.
 * @returns Lowercase hexadecimal digest.
 */
export function hashValue(value: unknown): string {
  return createHash('sha256').update(stableStringify(value), 'utf8').digest('hex')
}

/**
 * Validate that a value is representable as JSON without non-finite numbers or holes.
 * @param value Untrusted value.
 * @returns True when the value is a JSON value.
 */
export function isJsonValue(value: unknown): value is JsonValue {
  const ancestors = new WeakSet<object>()
  function visit(node: unknown): boolean {
    if (node === null) return true
    if (typeof node === 'string' || typeof node === 'boolean') return true
    if (typeof node === 'number') return Number.isFinite(node)
    if (!Array.isArray(node) && !isRecord(node)) return false
    if (ancestors.has(node)) return false
    ancestors.add(node)
    const valid = Array.isArray(node)
      ? Array.from({ length: node.length }, (_, index) => Object.hasOwn(node, index) && visit(node[index])).every(Boolean)
      : Object.values(node).every(visit)
    ancestors.delete(node)
    return valid
  }
  return visit(value)
}
