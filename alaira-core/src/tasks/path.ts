/** Relative-path normalization rejects traversal and platform-specific absolute forms before inspection. */
import { TaskSuiteError } from './error.ts'

const WINDOWS_DRIVE = /^[A-Za-z]:/

/**
 * Normalize a fixture or candidate path to forward-slash relative form.
 * This is data-level path hygiene, not operating-system confinement.
 * @param value Path supplied by a manifest or artifact.
 * @returns Normalized relative path.
 */
export function normalizeTaskPath(value: string): string {
  if (value.length === 0) throw new TaskSuiteError('UNSAFE_PATH', 'Path is empty')
  if (value.includes('\0')) throw new TaskSuiteError('UNSAFE_PATH', 'Path contains a NUL byte')
  if (value.includes('\\')) value = value.replaceAll('\\', '/')
  if (value.startsWith('/') || value.startsWith('//') || WINDOWS_DRIVE.test(value)) {
    throw new TaskSuiteError('UNSAFE_PATH', `Path must be relative: ${value}`)
  }
  const segments = value.split('/')
  if (segments.some(segment => segment.length === 0 || segment === '.' || segment === '..')) {
    throw new TaskSuiteError('UNSAFE_PATH', `Path contains an empty, current or parent segment: ${value}`)
  }
  return segments.join('/')
}

/**
 * Map a normalized relative task path to the confined evaluation workspace root.
 * Rejects absolute paths, drive letters and traversal before any container exec.
 * @param value Path supplied by a tool call.
 * @returns Absolute path under `/work`.
 */
export function workContainerPath(value: string): string {
  const relative = normalizeTaskPath(value)
  return `/work/${relative}`
}
