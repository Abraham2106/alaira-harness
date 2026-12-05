/** Artifact normalization applies explicit limits and path hygiene before any verifier reads the data. */
import { Buffer } from 'node:buffer'
import { hashValue, isRecord } from './canonical.ts'
import { TaskSuiteError } from './error.ts'
import { normalizeTaskPath } from './path.ts'
import type { CheckStatus, TaskCheck, TaskLimits } from './types.ts'

/** Captured Git output after validation. */
export interface NormalizedGitArtifact {
  readonly status: string | null
  readonly diff: string | null
}

/** Candidate artifact after path normalization and limit checks. */
export interface NormalizedArtifact {
  readonly text: string | null
  readonly files: ReadonlyMap<string, string>
  readonly filesProvided: boolean
  readonly deletedFiles: readonly string[]
  readonly git: NormalizedGitArtifact | null
}

/** Build one verifier observation. */
export function check(id: string, status: CheckStatus, detail: string | null = null): TaskCheck {
  return { id, status, detail }
}

/**
 * Validate and normalize an explicit candidate artifact.
 * @param raw Caller-supplied artifact; validated at this test-data boundary.
 * @param limits Resolved task limits.
 * @returns Normalized artifact plus its deterministic hash.
 */
export function normalizeArtifact(raw: unknown, limits: TaskLimits): { artifact: NormalizedArtifact; hash: string } {
  if (!isRecord(raw)) throw new TaskSuiteError('INVALID_ARTIFACT', 'Artifact must be an object')
  const text = optionalString(raw.text, 'text')
  const filesRaw = optionalRecord(raw.files, 'files')
  const git = optionalGit(raw.git)
  const files = new Map<string, string>()
  let totalBytes = text === null ? 0 : Buffer.byteLength(text, 'utf8')
  if (git !== null) totalBytes += (git.status === null ? 0 : Buffer.byteLength(git.status, 'utf8')) + (git.diff === null ? 0 : Buffer.byteLength(git.diff, 'utf8'))

  if (filesRaw !== null) {
    if (Object.keys(filesRaw).length > limits.maxFiles) {
      throw new TaskSuiteError('LIMIT_EXCEEDED', `Artifact exceeds ${limits.maxFiles} files`)
    }
    for (const [key, value] of Object.entries(filesRaw)) {
      const path = normalizeTaskPath(key)
      if (files.has(path)) throw new TaskSuiteError('INVALID_ARTIFACT', `Duplicate normalized path: ${path}`, { path })
      if (typeof value !== 'string') throw new TaskSuiteError('INVALID_ARTIFACT', `File ${path} must be a string`, { path })
      const bytes = Buffer.byteLength(value, 'utf8')
      if (bytes > limits.maxFileBytes) throw new TaskSuiteError('LIMIT_EXCEEDED', `File ${path} exceeds ${limits.maxFileBytes} bytes`, { path })
      totalBytes += bytes
      files.set(path, value)
    }
  }

  const deletedFiles = normalizeDeletedFiles(raw.deletedFiles, filesRaw !== null, files, limits)
  for (const path of deletedFiles) totalBytes += Buffer.byteLength(path, 'utf8')

  if (totalBytes > limits.maxArtifactBytes) {
    throw new TaskSuiteError('LIMIT_EXCEEDED', `Artifact exceeds ${limits.maxArtifactBytes} bytes`)
  }
  if (text === null && filesRaw === null && git === null) {
    throw new TaskSuiteError('INVALID_ARTIFACT', 'Artifact must contain text, files or Git output')
  }

  const artifact: NormalizedArtifact = { text, files, filesProvided: filesRaw !== null, deletedFiles, git }
  return { artifact, hash: hashValue(serializeArtifact(artifact)) }
}

function serializeArtifact(artifact: NormalizedArtifact): unknown {
  const files: Record<string, string> = Object.create(null) as Record<string, string>
  for (const [path, content] of artifact.files) files[path] = content
  return { text: artifact.text, files: artifact.filesProvided ? files : null, git: artifact.git,
    ...(artifact.deletedFiles.length ? { deletedFiles: artifact.deletedFiles } : {}) }
}

function normalizeDeletedFiles(value: unknown, filesProvided: boolean, files: ReadonlyMap<string, string>, limits: TaskLimits): readonly string[] {
  if (value === undefined) return []
  if (!filesProvided || !Array.isArray(value)) {
    throw new TaskSuiteError('INVALID_ARTIFACT', 'Artifact deletedFiles requires a files artifact and a list of paths')
  }
  if (value.length + files.size > limits.maxFiles) {
    throw new TaskSuiteError('LIMIT_EXCEEDED', `Artifact exceeds ${limits.maxFiles} files`)
  }
  const deleted = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string') throw new TaskSuiteError('INVALID_ARTIFACT', 'Deleted path must be a string')
    const path = normalizeTaskPath(item)
    if (deleted.has(path) || files.has(path)) throw new TaskSuiteError('INVALID_ARTIFACT', 'Duplicate or conflicting deleted path')
    deleted.add(path)
  }
  return [...deleted].sort()
}

function optionalString(value: unknown, label: string): string | null {
  if (value === undefined) return null
  if (typeof value !== 'string') throw new TaskSuiteError('INVALID_ARTIFACT', `Artifact ${label} must be a string`)
  return value
}

function optionalRecord(value: unknown, label: string): Record<string, unknown> | null {
  if (value === undefined) return null
  if (!isRecord(value)) throw new TaskSuiteError('INVALID_ARTIFACT', `Artifact ${label} must be an object`)
  return value
}

function optionalGit(value: unknown): NormalizedGitArtifact | null {
  if (value === undefined) return null
  const git = optionalRecord(value, 'git')
  if (git === null) return null
  const status = optionalString(git.status, 'git.status')
  const diff = optionalString(git.diff, 'git.diff')
  if (status === null && diff === null) {
    throw new TaskSuiteError('INVALID_ARTIFACT', 'Artifact git must include status or diff')
  }
  return { status, diff }
}
