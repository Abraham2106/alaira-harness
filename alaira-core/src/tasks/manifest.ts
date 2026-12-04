/** Strict manifest parsing keeps malformed tasks as errors and missing capabilities as unsupported. */
import { deepFreeze } from '../util.ts'
import { hashValue, isJsonValue, isRecord } from './canonical.ts'
import { TaskSuiteError } from './error.ts'
import { normalizeTaskPath } from './path.ts'
import type {
  ExpectedFile,
  GitDiffExpectation,
  TaskDefinition,
  TaskInput,
  TaskLimits,
  TaskManifest,
  TaskMetric,
  TaskModality,
  VerifierSpec,
} from './types.ts'

/** Stable identity written into every task manifest. */
export const TASK_SUITE = 'alaira-task-suite'

/** Default artifact ceilings; manifests may tighten but not exceed the hard caps. */
export const DEFAULT_LIMITS: TaskLimits = Object.freeze({
  maxArtifactBytes: 1_048_576,
  maxFileBytes: 262_144,
  maxFiles: 128,
})

const HARD_LIMITS: TaskLimits = {
  maxArtifactBytes: 16_777_216,
  maxFileBytes: 4_194_304,
  maxFiles: 1_024,
}

const CAPABILITIES = new Set(['text', 'files', 'git-snapshot'])
const MODALITIES = new Set<TaskModality>(['text', 'files', 'git-snapshot'])
const NORMALIZATIONS = new Set(['none', 'trim', 'crlf', 'trim+crlf'])
const METRIC_UNITS = new Set(['ratio', 'count', 'bytes', 'milliseconds'])
const RESERVED_PATHS = new Set(['__proto__', 'constructor', 'prototype'])
const SHA256 = /^[a-f0-9]{64}$/

type KnownVerifierKind = 'exact-text' | 'json-subset' | 'text-checks' | 'file-set' | 'git-snapshot'

interface ParsedVerifier {
  readonly spec: VerifierSpec
  readonly kind: KnownVerifierKind | null
  readonly unsupportedReason: string | null
}

/**
 * Parse and validate one task manifest.
 * @param raw JSON value read from a task file or supplied by a caller.
 * @param source File name used in diagnostics.
 * @returns Normalized definition with manifest and input hashes.
 */
export function parseTaskManifest(raw: unknown, source = '<inline>'): TaskDefinition {
  const root = requireRecord(raw, 'manifest', source)
  allowedKeys(root, ['suite', 'suiteVersion', 'id', 'version', 'title', 'modality', 'input', 'limits', 'metric', 'requires', 'verifier'], 'manifest', source)
  if (root.suite !== TASK_SUITE) throw invalid(`Expected suite ${TASK_SUITE}`, source)
  const suiteVersion = requireText(root.suiteVersion, 'suiteVersion', source)
  if (suiteVersion !== '1.0.0') throw invalid(`Unsupported suite version: ${suiteVersion}`, source)
  const id = requireText(root.id, 'id', source)
  const version = requireText(root.version, 'version', source)
  const title = requireText(root.title, 'title', source)
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(id)) throw invalid(`Invalid task id: ${id}`, source)
  if (!/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$/.test(version)) {
    throw invalid(`Invalid task version: ${version}`, source)
  }
  if (!/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$/.test(suiteVersion)) {
    throw invalid(`Invalid suite version: ${suiteVersion}`, source)
  }

  const declaredModality = requireText(root.modality, 'modality', source)
  const modality: TaskModality = MODALITIES.has(declaredModality as TaskModality)
    ? declaredModality as TaskModality
    : 'unsupported'
  const input = parseInput(root.input, source)
  const limits = parseLimits(root.limits, source)
  const metric = parseMetric(root.metric, source)
  const requires = root.requires === undefined ? [] : requireTextArray(root.requires, 'requires', source)
  const parsedVerifier = parseVerifier(root.verifier, source)

  if (modality !== 'unsupported' && parsedVerifier.kind !== null && !matchesModality(modality, parsedVerifier.kind)) {
    throw invalid(`Verifier ${parsedVerifier.kind} does not match modality ${modality}`, source)
  }

  const missingCapability = requires.find(capability => !CAPABILITIES.has(capability))
  const unsupportedReason = modality === 'unsupported'
    ? `modality:${declaredModality}`
    : missingCapability === undefined
      ? parsedVerifier.unsupportedReason
      : `capability:${missingCapability}`

  const manifest: TaskManifest = {
    suite: TASK_SUITE,
    suiteVersion,
    id,
    version,
    title,
    modality,
    input,
    verifier: parsedVerifier.spec,
    limits,
    metric,
    requires,
  }

  return deepFreeze({
    manifest,
    declaredModality,
    manifestHash: hashValue(root),
    inputHash: hashValue(input),
    unsupportedReason,
  })
}

function parseInput(raw: unknown, source: string): TaskInput {
  const input = requireRecord(raw, 'input', source)
  allowedKeys(input, ['fixtures', 'instructions'], 'input', source)
  const fixturesRaw = requireRecord(input.fixtures, 'input.fixtures', source)
  const fixtures: Record<string, string> = Object.create(null) as Record<string, string>
  for (const [key, value] of Object.entries(fixturesRaw)) {
    const path = safePath(key, source)
    if (path in fixtures) throw invalid(`Duplicate fixture path: ${path}`, source)
    if (typeof value !== 'string') throw invalid(`Fixture ${path} must be a string`, source)
    fixtures[path] = value
  }
  return {
    fixtures,
    ...(input.instructions === undefined ? {} : { instructions: requireText(input.instructions, 'input.instructions', source) }),
  }
}

function parseLimits(raw: unknown, source: string): TaskLimits {
  if (raw === undefined) return DEFAULT_LIMITS
  const limits = requireRecord(raw, 'limits', source)
  allowedKeys(limits, ['maxArtifactBytes', 'maxFileBytes', 'maxFiles'], 'limits', source)
  return {
    maxArtifactBytes: parseLimit(limits.maxArtifactBytes, 'limits.maxArtifactBytes', DEFAULT_LIMITS.maxArtifactBytes, HARD_LIMITS.maxArtifactBytes, source),
    maxFileBytes: parseLimit(limits.maxFileBytes, 'limits.maxFileBytes', DEFAULT_LIMITS.maxFileBytes, HARD_LIMITS.maxFileBytes, source),
    maxFiles: parseLimit(limits.maxFiles, 'limits.maxFiles', DEFAULT_LIMITS.maxFiles, HARD_LIMITS.maxFiles, source),
  }
}

function parseLimit(raw: unknown, label: string, fallback: number, hard: number, source: string): number {
  if (raw === undefined) return fallback
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw <= 0 || raw > hard) {
    throw invalid(`${label} must be an integer between 1 and ${hard}`, source)
  }
  return raw
}

function parseMetric(raw: unknown, source: string): TaskMetric | null {
  if (raw === undefined || raw === null) return null
  const metric = requireRecord(raw, 'metric', source)
  allowedKeys(metric, ['name', 'unit'], 'metric', source)
  const name = requireText(metric.name, 'metric.name', source)
  const unit = requireText(metric.unit, 'metric.unit', source)
  if (!METRIC_UNITS.has(unit)) throw invalid(`Unknown metric unit: ${unit}`, source)
  return { name, unit: unit as TaskMetric['unit'] }
}

function parseVerifier(raw: unknown, source: string): ParsedVerifier {
  const verifier = requireRecord(raw, 'verifier', source)
  const kind = requireText(verifier.kind, 'verifier.kind', source)
  switch (kind) {
    case 'exact-text': return { spec: parseExactText(verifier, source), kind, unsupportedReason: null }
    case 'json-subset': return { spec: parseJsonSubset(verifier, source), kind, unsupportedReason: null }
    case 'text-checks': return { spec: parseTextChecks(verifier, source), kind, unsupportedReason: null }
    case 'file-set': return { spec: parseFileSet(verifier, source), kind, unsupportedReason: null }
    case 'git-snapshot': return { spec: parseGitSnapshot(verifier, source), kind, unsupportedReason: null }
    default:
      return {
        spec: { kind: 'unsupported', declaredKind: kind, reason: `verifier-kind:${kind}` },
        kind: null,
        unsupportedReason: `verifier-kind:${kind}`,
      }
  }
}

function parseExactText(raw: Record<string, unknown>, source: string): VerifierSpec {
  allowedKeys(raw, ['kind', 'expected', 'normalize'], 'verifier', source)
  const expected = requireTextValue(raw.expected, 'verifier.expected', source)
  const normalize = raw.normalize === undefined ? 'none' : requireText(raw.normalize, 'verifier.normalize', source)
  if (!NORMALIZATIONS.has(normalize)) throw invalid(`Unknown normalization: ${normalize}`, source)
  return { kind: 'exact-text', expected, normalize: normalize as 'none' | 'trim' | 'crlf' | 'trim+crlf' }
}

function parseJsonSubset(raw: Record<string, unknown>, source: string): VerifierSpec {
  allowedKeys(raw, ['kind', 'expected', 'allowExtra'], 'verifier', source)
  if (!('expected' in raw)) throw invalid('verifier.expected is required', source)
  if (!isJsonValue(raw.expected)) throw invalid('verifier.expected must be a JSON value', source)
  const allowExtra = raw.allowExtra === undefined ? true : requireBoolean(raw.allowExtra, 'verifier.allowExtra', source)
  return { kind: 'json-subset', expected: structuredClone(raw.expected), allowExtra }
}

function parseTextChecks(raw: Record<string, unknown>, source: string): VerifierSpec {
  allowedKeys(raw, ['kind', 'required', 'forbidden', 'maxLines', 'ignoreCase'], 'verifier', source)
  const required = raw.required === undefined ? [] : requireLiteralArray(raw.required, 'verifier.required', source)
  const forbidden = raw.forbidden === undefined ? [] : requireLiteralArray(raw.forbidden, 'verifier.forbidden', source)
  const maxLines = raw.maxLines === undefined ? null : parsePositiveInteger(raw.maxLines, 'verifier.maxLines', source)
  const ignoreCase = raw.ignoreCase === undefined ? false : requireBoolean(raw.ignoreCase, 'verifier.ignoreCase', source)
  if (required.length === 0 && forbidden.length === 0 && maxLines === null) {
    throw invalid('text-checks requires at least one assertion', source)
  }
  return { kind: 'text-checks', required, forbidden, maxLines, ignoreCase }
}

function parseFileSet(raw: Record<string, unknown>, source: string): VerifierSpec {
  allowedKeys(raw, ['kind', 'expected', 'allowExtra'], 'verifier', source)
  const expectedRaw = requireRecord(raw.expected, 'verifier.expected', source)
  const expected: Record<string, ExpectedFile> = Object.create(null) as Record<string, ExpectedFile>
  for (const [key, value] of Object.entries(expectedRaw)) {
    const path = safePath(key, source)
    if (path in expected) throw invalid(`Duplicate expected file: ${path}`, source)
    const entry = requireRecord(value, `verifier.expected.${path}`, source)
    const kind = requireText(entry.kind, `verifier.expected.${path}.kind`, source)
    if (kind === 'text') {
      allowedKeys(entry, ['kind', 'text'], `verifier.expected.${path}`, source)
      expected[path] = { kind, text: requireTextValue(entry.text, `verifier.expected.${path}.text`, source) }
    } else if (kind === 'sha256') {
      allowedKeys(entry, ['kind', 'digest'], `verifier.expected.${path}`, source)
      const digest = requireText(entry.digest, `verifier.expected.${path}.digest`, source)
      if (!SHA256.test(digest)) throw invalid(`Invalid SHA-256 digest for ${path}`, source)
      expected[path] = { kind, digest }
    } else {
      throw invalid(`Unknown expected-file kind: ${kind}`, source)
    }
  }
  if (Object.keys(expected).length === 0) throw invalid('file-set requires at least one expected file', source)
  const allowExtra = raw.allowExtra === undefined ? false : requireBoolean(raw.allowExtra, 'verifier.allowExtra', source)
  return { kind: 'file-set', expected, allowExtra }
}

function parseGitSnapshot(raw: Record<string, unknown>, source: string): VerifierSpec {
  allowedKeys(raw, ['kind', 'status', 'diff', 'normalizeEol'], 'verifier', source)
  const status = raw.status === undefined ? null : requireTextValue(raw.status, 'verifier.status', source)
  const diff = raw.diff === undefined ? null : parseGitDiff(raw.diff, source)
  if (status === null && diff === null) throw invalid('git-snapshot requires a status or diff assertion', source)
  const normalizeEol = raw.normalizeEol === undefined ? true : requireBoolean(raw.normalizeEol, 'verifier.normalizeEol', source)
  return { kind: 'git-snapshot', status, diff, normalizeEol }
}

function parseGitDiff(raw: unknown, source: string): GitDiffExpectation {
  const diff = requireRecord(raw, 'verifier.diff', source)
  allowedKeys(diff, ['requiredPaths', 'forbiddenPaths', 'requiredLines'], 'verifier.diff', source)
  const requiredPaths = diff.requiredPaths === undefined
    ? []
    : requirePathArray(diff.requiredPaths, 'verifier.diff.requiredPaths', source)
  const forbiddenPaths = diff.forbiddenPaths === undefined
    ? []
    : requirePathArray(diff.forbiddenPaths, 'verifier.diff.forbiddenPaths', source)
  const requiredLines = diff.requiredLines === undefined
    ? []
    : requireLiteralArray(diff.requiredLines, 'verifier.diff.requiredLines', source)
  if (requiredPaths.length === 0 && forbiddenPaths.length === 0 && requiredLines.length === 0) {
    throw invalid('git diff requires at least one path or line assertion', source)
  }
  return { requiredPaths, forbiddenPaths, requiredLines }
}

function matchesModality(modality: Exclude<TaskModality, 'unsupported'>, kind: KnownVerifierKind): boolean {
  if (modality === 'text') return kind === 'exact-text' || kind === 'json-subset' || kind === 'text-checks'
  if (modality === 'files') return kind === 'file-set'
  return kind === 'git-snapshot'
}

function requireRecord(value: unknown, label: string, source: string): Record<string, unknown> {
  if (!isRecord(value)) throw invalid(`${label} must be an object`, source)
  return value
}

function requireText(value: unknown, label: string, source: string): string {
  const text = requireTextValue(value, label, source)
  if (text.length === 0) throw invalid(`${label} cannot be empty`, source)
  return text
}

function requireTextValue(value: unknown, label: string, source: string): string {
  if (typeof value !== 'string') throw invalid(`${label} must be a string`, source)
  return value
}

function requireBoolean(value: unknown, label: string, source: string): boolean {
  if (typeof value !== 'boolean') throw invalid(`${label} must be a boolean`, source)
  return value
}

function requireTextArray(value: unknown, label: string, source: string): string[] {
  if (!Array.isArray(value)) throw invalid(`${label} must be an array`, source)
  return value.map((entry, index) => requireText(entry, `${label}[${index}]`, source))
}

function requireLiteralArray(value: unknown, label: string, source: string): string[] {
  if (!Array.isArray(value)) throw invalid(`${label} must be an array`, source)
  return value.map((entry, index) => {
    if (typeof entry !== 'string' || entry.length === 0) throw invalid(`${label}[${index}] must be a non-empty string`, source)
    return entry
  })
}

function requirePathArray(value: unknown, label: string, source: string): string[] {
  if (!Array.isArray(value)) throw invalid(`${label} must be an array`, source)
  return value.map((entry, index) => {
    if (typeof entry !== 'string') throw invalid(`${label}[${index}] must be a string`, source)
    return safePath(entry, source)
  })
}

function parsePositiveInteger(value: unknown, label: string, source: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw invalid(`${label} must be a positive integer`, source)
  }
  return value
}

function safePath(value: string, source: string): string {
  const path = normalizeTaskPath(value)
  if (RESERVED_PATHS.has(path)) throw invalid(`Reserved path: ${path}`, source)
  return path
}

function invalid(message: string, source: string): TaskSuiteError {
  return new TaskSuiteError('INVALID_MANIFEST', message, { path: source })
}

function allowedKeys(record: Record<string, unknown>, keys: readonly string[], label: string, source: string): void {
  const unknown = Object.keys(record).find(key => !keys.includes(key))
  if (unknown !== undefined) throw invalid(`Unknown field ${label}.${unknown}`, source)
}
