/** Deterministic verifiers inspect normalized artifacts as data; they never execute candidate content. */
import { createHash } from 'node:crypto'
import type { NormalizedArtifact } from './artifact.ts'
import { check } from './artifact.ts'
import { isRecord } from './canonical.ts'
import { TaskSuiteError } from './error.ts'
import type { GitDiffExpectation, JsonValue, TaskCheck, TaskDefinition } from './types.ts'

/**
 * Apply the task's declared verifier to an already normalized artifact.
 * @param definition Parsed task definition.
 * @param artifact Normalized candidate artifact.
 * @returns Checks in deterministic order.
 */
export function verify(definition: TaskDefinition, artifact: NormalizedArtifact): readonly TaskCheck[] {
  const verifier = definition.manifest.verifier
  switch (verifier.kind) {
    case 'exact-text': return verifyExactText(verifier.expected, verifier.normalize, artifact)
    case 'json-subset': return verifyJsonSubset(verifier.expected, verifier.allowExtra ?? true, artifact)
    case 'text-checks': return verifyTextChecks(verifier.required, verifier.forbidden, verifier.maxLines, verifier.ignoreCase ?? false, artifact)
    case 'file-set': return verifyFileSet(verifier.expected, verifier.allowExtra, artifact)
    case 'git-snapshot': return verifyGitSnapshot(verifier.status, verifier.diff, verifier.normalizeEol, artifact)
    case 'unsupported': throw new TaskSuiteError('INVALID_MANIFEST', `Unsupported verifier: ${verifier.declaredKind}`)
  }
}

function verifyExactText(expected: string, normalize: 'none' | 'trim' | 'crlf' | 'trim+crlf', artifact: NormalizedArtifact): readonly TaskCheck[] {
  const actual = requireText(artifact, 'exact-text')
  const left = normalizeText(expected, normalize)
  const right = normalizeText(actual, normalize)
  if (left === right) return [check('text.exact', 'pass')]
  return [check('text.exact', 'fail', `expectedSha256=${sha256(left)} actualSha256=${sha256(right)}`)]
}

function verifyJsonSubset(expected: JsonValue, allowExtra: boolean, artifact: NormalizedArtifact): readonly TaskCheck[] {
  const actual = requireText(artifact, 'json-subset')
  let parsed: unknown
  try {
    parsed = JSON.parse(actual)
  } catch {
    return [check('json.parse', 'error', 'Candidate text is not valid JSON')]
  }
  const mismatch = firstJsonMismatch(expected, parsed, '$', allowExtra)
  if (mismatch === null) return [check('json.parse', 'pass'), check('json.subset', 'pass')]
  return [check('json.parse', 'pass'), check('json.subset', 'fail', `mismatch=${mismatch}`)]
}

function verifyTextChecks(
  required: readonly string[],
  forbidden: readonly string[],
  maxLines: number | null,
  ignoreCase: boolean,
  artifact: NormalizedArtifact,
): readonly TaskCheck[] {
  const text = requireText(artifact, 'text-checks')
  const searchedText = ignoreCase ? text.toLowerCase() : text
  const checks: TaskCheck[] = []
  for (const [index, literal] of required.entries()) {
    const searchedLiteral = ignoreCase ? literal.toLowerCase() : literal
    checks.push(check(`text.required:${index}`, searchedText.includes(searchedLiteral) ? 'pass' : 'fail', `literal=${literal}`))
  }
  for (const [index, literal] of forbidden.entries()) {
    const searchedLiteral = ignoreCase ? literal.toLowerCase() : literal
    checks.push(check(`text.forbidden:${index}`, searchedText.includes(searchedLiteral) ? 'fail' : 'pass', `literal=${literal}`))
  }
  if (maxLines !== null) {
    const lines = countLines(text)
    checks.push(check('text.lines', lines <= maxLines ? 'pass' : 'fail', `observed=${lines} maximum=${maxLines}`))
  }
  return checks
}

function verifyFileSet(
  expected: Readonly<Record<string, { readonly kind: 'text'; readonly text: string } | { readonly kind: 'sha256'; readonly digest: string }>>,
  allowExtra: boolean,
  artifact: NormalizedArtifact,
): readonly TaskCheck[] {
  if (!artifact.filesProvided) throw new TaskSuiteError('INVALID_ARTIFACT', 'File-set task requires a files artifact')
  const checks: TaskCheck[] = artifact.deletedFiles.map(path => check(`file.deleted:${path}`, 'fail', 'A fixture was removed'))
  for (const [path, file] of Object.entries(expected)) {
    const actual = artifact.files.get(path)
    if (actual === undefined) {
      checks.push(check(`file.present:${path}`, 'fail', 'missing'))
      continue
    }
    checks.push(check(`file.present:${path}`, 'pass'))
    if (file.kind === 'text') {
      checks.push(check(`file.content:${path}`, actual === file.text ? 'pass' : 'fail', `expectedSha256=${sha256(file.text)} actualSha256=${sha256(actual)}`))
    } else {
      checks.push(check(`file.content:${path}`, sha256(actual) === file.digest ? 'pass' : 'fail', `expectedSha256=${file.digest} actualSha256=${sha256(actual)}`))
    }
  }
  if (!allowExtra) {
    for (const path of artifact.files.keys()) {
      if (!Object.hasOwn(expected, path)) checks.push(check(`file.extra:${path}`, 'fail', 'unexpected'))
    }
  }
  return checks
}

function verifyGitSnapshot(
  expectedStatus: string | null,
  expectedDiff: GitDiffExpectation | null,
  normalizeEol: boolean,
  artifact: NormalizedArtifact,
): readonly TaskCheck[] {
  if (artifact.git === null) throw new TaskSuiteError('INVALID_ARTIFACT', 'Git task requires a git artifact')
  const checks: TaskCheck[] = []
  if (expectedStatus !== null) {
    if (artifact.git.status === null) {
      checks.push(check('git.status', 'fail', 'missing'))
    } else {
      const left = normalizeEol ? normalizeEolText(expectedStatus) : expectedStatus
      const right = normalizeEol ? normalizeEolText(artifact.git.status) : artifact.git.status
      checks.push(check('git.status', left === right ? 'pass' : 'fail', left === right ? null : `expectedSha256=${sha256(left)} actualSha256=${sha256(right)}`))
    }
  }
  if (expectedDiff !== null) {
    if (artifact.git.diff === null) {
      checks.push(check('git.diff', 'fail', 'missing'))
    } else {
      const diff = normalizeEol ? normalizeEolText(artifact.git.diff) : artifact.git.diff
      const lines = new Set(diff.split('\n'))
      for (const [index, path] of expectedDiff.requiredPaths.entries()) {
        checks.push(check(`git.diff.required:${index}`, lines.has(diffHeader(path)) ? 'pass' : 'fail', `path=${path}`))
      }
      for (const [index, path] of expectedDiff.forbiddenPaths.entries()) {
        checks.push(check(`git.diff.forbidden:${index}`, lines.has(diffHeader(path)) ? 'fail' : 'pass', `path=${path}`))
      }
      for (const [index, line] of expectedDiff.requiredLines.entries()) {
        checks.push(check(`git.diff.line:${index}`, lines.has(line) ? 'pass' : 'fail', `line=${line}`))
      }
    }
  }
  return checks
}

function requireText(artifact: NormalizedArtifact, verifier: string): string {
  if (artifact.text === null) throw new TaskSuiteError('INVALID_ARTIFACT', `${verifier} task requires a text artifact`)
  return artifact.text
}

function normalizeText(value: string, mode: 'none' | 'trim' | 'crlf' | 'trim+crlf'): string {
  const eol = mode === 'crlf' || mode === 'trim+crlf' ? normalizeEolText(value) : value
  return mode === 'trim' || mode === 'trim+crlf' ? eol.trim() : eol
}

function normalizeEolText(value: string): string {
  return value.replaceAll('\r\n', '\n').replaceAll('\r', '\n')
}

function countLines(value: string): number {
  if (value.length === 0) return 0
  const normalized = normalizeEolText(value)
  return normalized.endsWith('\n') ? normalized.split('\n').length - 1 : normalized.split('\n').length
}

function diffHeader(path: string): string {
  return `diff --git a/${path} b/${path}`
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function firstJsonMismatch(expected: JsonValue, actual: unknown, path: string, allowExtra: boolean): string | null {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return path
    if (expected.length !== actual.length) return `${path}.length`
    for (let index = 0; index < expected.length; index += 1) {
      const mismatch = firstJsonMismatch(expected[index] as JsonValue, actual[index], `${path}[${index}]`, allowExtra)
      if (mismatch !== null) return mismatch
    }
    return null
  }
  if (expected !== null && typeof expected === 'object') {
    if (!isRecord(actual)) return path
    const record = expected as { readonly [key: string]: JsonValue }
    for (const key of Object.keys(record)) {
      if (!Object.hasOwn(actual, key)) return `${path}.${key}`
      const mismatch = firstJsonMismatch(record[key] as JsonValue, actual[key], `${path}.${key}`, allowExtra)
      if (mismatch !== null) return mismatch
    }
    if (!allowExtra) {
      const extraKey = Object.keys(actual).find(key => !Object.hasOwn(record, key))
      if (extraKey !== undefined) return `${path}.${extraKey}`
    }
    return null
  }
  return Object.is(expected, actual) ? null : path
}
