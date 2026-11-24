import type { JsonValue } from './types.ts';
/**
 * Test whether a value is a non-array object.
 * @param value Untrusted JSON or runtime value.
 * @returns True for plain records.
 */
export declare function isRecord(value: unknown): value is Record<string, unknown>;
/**
 * Serialize a JSON value with sorted object keys.
 * @param value JSON-compatible value.
 * @returns Canonical JSON text.
 */
export declare function stableStringify(value: unknown): string;
/**
 * Hash a JSON value with SHA-256 over its canonical form.
 * @param value JSON-compatible value.
 * @returns Lowercase hexadecimal digest.
 */
export declare function hashValue(value: unknown): string;
/**
 * Validate that a value is representable as JSON without non-finite numbers or holes.
 * @param value Untrusted value.
 * @returns True when the value is a JSON value.
 */
export declare function isJsonValue(value: unknown): value is JsonValue;
