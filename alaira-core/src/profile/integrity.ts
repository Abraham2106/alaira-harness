import { createHash } from 'node:crypto'
import { open, lstat, realpath } from 'node:fs/promises'
import { lstatSync, openSync, readSync, closeSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { assertRelativePosixPrefix } from './posix-path.ts'
import type { KernelIntegritySpec } from './types.ts'

function digestFile(contents: Buffer): string {
  return createHash('sha256').update(contents).digest('hex')
}

async function hashRegularFile(filePath: string): Promise<string> {
  const stat = await lstat(filePath)
  if (stat.isSymbolicLink()) throw new Error(`integrity path is a symlink: ${filePath}`)
  if (!stat.isFile()) throw new Error(`integrity path is not a regular file: ${filePath}`)
  const handle = await open(filePath, 'r')
  try {
    const buf = Buffer.alloc(stat.size)
    const { bytesRead } = await handle.read(buf, 0, stat.size, 0)
    if (bytesRead !== stat.size) throw new Error(`integrity read truncated: ${filePath}`)
    return digestFile(buf)
  }
  finally {
    await handle.close()
  }
}

/**
 * Verify declared kernel/manifest files at startup (Invariante I1). Fails closed on any mismatch.
 * @param root Directory containing integrity paths (relative posix).
 * @param spec Declared file digests from the host manifest.
 */
export async function verifyKernelIntegrity(root: string, spec: KernelIntegritySpec): Promise<void> {
  const rootReal = await resolveExistingRoot(root)
  for (const entry of spec.files) {
    assertRelativePosixPrefix(entry.path, `integrity.files.${entry.path}`)
    if (!/^[a-f0-9]{64}$/.test(entry.digest)) throw new Error(`integrity.files.${entry.path}: invalid digest`)
    const absolute = path.join(rootReal, ...entry.path.split('/'))
    const actual = await hashRegularFile(absolute)
    if (actual !== entry.digest) throw new Error(`kernel integrity mismatch: ${entry.path}`)
  }
}

/** SHA-256 of a regular, non-symlink file, read synchronously. */
export function hashRegularFileSync(filePath: string): string {
  const stat = lstatSync(filePath)
  if (stat.isSymbolicLink()) throw new Error(`integrity path is a symlink: ${filePath}`)
  if (!stat.isFile()) throw new Error(`integrity path is not a regular file: ${filePath}`)
  const handle = openSync(filePath, 'r')
  try {
    const buf = Buffer.alloc(stat.size)
    const bytesRead = readSync(handle, buf, 0, stat.size, 0)
    if (bytesRead !== stat.size) throw new Error(`integrity read truncated: ${filePath}`)
    return digestFile(buf)
  }
  finally {
    closeSync(handle)
  }
}

/** Synchronous startup gate used by the Cordis service constructor. */
export function verifyKernelIntegritySync(root: string, spec: KernelIntegritySpec): void {
  const rootStat = lstatSync(root)
  if (rootStat.isSymbolicLink()) throw new Error('integrity root must not be a symlink')
  const rootReal = realpathSync(root)
  for (const entry of spec.files) {
    assertRelativePosixPrefix(entry.path, `integrity.files.${entry.path}`)
    if (!/^[a-f0-9]{64}$/.test(entry.digest)) throw new Error(`integrity.files.${entry.path}: invalid digest`)
    const absolute = path.join(rootReal, ...entry.path.split('/'))
    const actual = hashRegularFileSync(absolute)
    if (actual !== entry.digest) throw new Error(`kernel integrity mismatch: ${entry.path}`)
  }
}

async function resolveExistingRoot(root: string): Promise<string> {
  const stat = await lstat(root)
  if (stat.isSymbolicLink()) throw new Error('integrity root must not be a symlink')
  return realpath(root)
}

/** Hash a file for tests and host manifest authoring. */
export async function sha256File(filePath: string): Promise<string> {
  return hashRegularFile(filePath)
}

/** Convenience for small fixture bytes in tests. */
export function sha256Utf8(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}
