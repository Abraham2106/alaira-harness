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
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Recursively sort object keys while preserving array order.
 * @param value JSON-compatible value.
 * @returns Value with deterministic key order.
 */
function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue)
  if (!isRecord(value)) return value
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(value).sort()) sorted[key] = canonicalValue(value[key])
  return sorted
}

/**
 * Serialize a JSON value with sorted object keys.
 * @param value JSON-compatible value.
 * @returns Canonical JSON text.
 */
export function stableStringify(value: unknown): string {
  const json = JSON.stringify(canonicalValue(value))
  if (json === undefined) throw new TaskSuiteError('INVALID_MANIFEST', 'Value is not JSON-serializable')
  return json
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
  if (value === null) return true
  if (typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every(isJsonValue)
  if (!isRecord(value)) return false
  return Object.values(value).every(isJsonValue)
}
