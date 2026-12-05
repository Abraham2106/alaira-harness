/**
 * Exclusive GPU lock (ADR-D4): the product and a campaign must not load models at the same time. The lock is a file
 * created with O_EXCL that names its owner; a lock whose owner process no longer exists is stale and may be taken.
 */
import { randomUUID } from 'node:crypto'
import { closeSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs'

export class GpuLockError extends Error {
  constructor(readonly holder: GpuLockOwner | null, message: string) {
    super(message)
    this.name = 'GpuLockError'
  }
}

export interface GpuLockOwner {
  readonly pid: number
  readonly purpose: string
  readonly since: string
  /** Distinguishes two locks taken by the same process. */
  readonly token: string
}

export interface GpuLock {
  readonly path: string
  readonly owner: GpuLockOwner
  release(): void
}

function readOwner(path: string): GpuLockOwner | null {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as Partial<GpuLockOwner>
    return Number.isSafeInteger(value.pid) && typeof value.purpose === 'string' && typeof value.since === 'string' && typeof value.token === 'string'
      ? value as GpuLockOwner
      : null
  } catch { return null }
}

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true } catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM' }
}

/**
 * Take the lock or throw `GpuLockError` naming the current holder. A stale lock (dead owner) is replaced once.
 * @param isAlive Injected for tests.
 */
export function acquireGpuLock(path: string, purpose: string, isAlive: (pid: number) => boolean = alive): GpuLock {
  const owner: GpuLockOwner = Object.freeze({ pid: process.pid, purpose, since: new Date().toISOString(), token: randomUUID() })
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, 'wx', 0o600)
      try { writeSync(fd, JSON.stringify(owner)) } finally { closeSync(fd) }
      let released = false
      return {
        path, owner,
        release() {
          if (released) return
          released = true
          if (readOwner(path)?.token === owner.token) unlinkSync(path)
        },
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const holder = readOwner(path)
      if (attempt === 0 && holder !== null && !isAlive(holder.pid)) {
        try { unlinkSync(path) } catch (_staleLockRemovalError) { /* another process took it first; the retry will see that */ }
        continue
      }
      throw new GpuLockError(holder, holder === null
        ? 'gpu-lock: lock file exists with an unreadable owner; remove it only after checking no model is loaded'
        : `gpu-lock: GPU in use by pid ${holder.pid} (${holder.purpose}) since ${holder.since}`)
    }
  }
  throw new GpuLockError(readOwner(path), 'gpu-lock: could not take the lock')
}
