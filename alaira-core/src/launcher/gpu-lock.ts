/**
 * Exclusive GPU lock (ADR-D4): the product and a campaign must not load models at the same time. The lock is a file
 * created with O_EXCL that names its owner; a lock whose owner process no longer exists is stale and may be taken.
 */
import { randomUUID } from 'node:crypto'
import { closeSync, lstatSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs'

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
    return Number.isSafeInteger(value.pid) && Number(value.pid) > 0 && typeof value.purpose === 'string' && typeof value.since === 'string' && typeof value.token === 'string'
      ? value as GpuLockOwner
      : null
  } catch { return null }
}

/**
 * Serialize only stale reclaimers; uncontended acquisition keeps just O_EXCL.
 * The local database's OS write lock goes away with a crashed reclaimer.
 */
function reclaimStale(path: string, expected: GpuLockOwner, isAlive: (pid: number) => boolean): boolean {
  const coordinator = path + '.reclaim.sqlite'
  try { closeSync(openSync(coordinator, 'wx', 0o600)) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
  if (!lstatSync(coordinator).isFile()) throw new GpuLockError(null, 'gpu-lock: invalid stale-recovery coordinator')
  const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite') | undefined
  if (!sqlite) throw new GpuLockError(null, 'gpu-lock: SQLite stale recovery unavailable')
  const db = new sqlite.DatabaseSync(coordinator)
  try {
    try { db.exec('BEGIN IMMEDIATE') }
    catch (error) {
      if ((error as {errcode?:unknown}).errcode === 5) return false // another reclaimer owns the write boundary
      throw error
    }
    const current = readOwner(path)
    if (!current || current.token !== expected.token || current.pid !== expected.pid || isAlive(current.pid)) return false
    unlinkSync(path)
    return true
  } finally {
    db.close()
  }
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
      if (attempt === 0 && holder !== null && !isAlive(holder.pid) && reclaimStale(path, holder, isAlive)) continue
      const current = readOwner(path)
      throw new GpuLockError(current, current === null
        ? 'gpu-lock: lock file exists with an unreadable owner; remove it only after checking no model is loaded'
        : `gpu-lock: GPU in use by pid ${current.pid} (${current.purpose}) since ${current.since}`)
    }
  }
  throw new GpuLockError(readOwner(path), 'gpu-lock: could not take the lock')
}
