import type { ActiveProfilePointer, PointerPublication } from '../stores/profile-store.ts'
import { createHash, randomUUID } from 'node:crypto'
import { closeSync, constants, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { ActivePointerRecord, ModelHarnessProfile } from './types.ts'
import { ProfileMismatchError } from './types.ts'
import type { ModelHarnessProfileStore } from './profile-store.ts'

const SHA256 = /^[a-f0-9]{64}$/

function plainObject(value: unknown, keys: readonly string[], path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) {
    throw new Error(`${path}: expected plain object`)
  }
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Error(`${path}.${key}: unsupported field`)
  return value as Record<string, unknown>
}

function digestLabel(value: unknown, path: string): string {
  if (typeof value !== 'string' || !SHA256.test(value)) throw new Error(`${path}: expected sha256 hex`)
  return value
}

function parsePointer(value: unknown): ActivePointerRecord {
  const root = plainObject(value, ['version', 'profileDigest', 'markDigest', 'revertDigest', 'revertMarkDigest'], 'pointer')
  if (root.version !== 1) throw new Error('pointer.version: unsupported version')
  const record: ActivePointerRecord = {
    version: 1,
    profileDigest: digestLabel(root.profileDigest, 'pointer.profileDigest'),
  }
  if (root.markDigest !== undefined) Object.assign(record, { markDigest: digestLabel(root.markDigest, 'pointer.markDigest') })
  if (root.revertDigest !== undefined) Object.assign(record, { revertDigest: digestLabel(root.revertDigest, 'pointer.revertDigest') })
  if (root.revertMarkDigest !== undefined) {
    if (root.revertDigest === undefined) throw new Error('pointer.revertMarkDigest: requires revertDigest')
    Object.assign(record, { revertMarkDigest: digestLabel(root.revertMarkDigest, 'pointer.revertMarkDigest') })
  }
  return record
}

function syncPointerDirectory(path: string): void {
  if (process.platform === 'win32') return
  const directory = openSync(dirname(path),'r')
  try { fsyncSync(directory) } finally { closeSync(directory) }
}

function writeAtomically(path: string, contents: string): void {
  const temporary = `${path}.${randomUUID()}.tmp`
  mkdirSync(dirname(path), { recursive: true })
  const fd = openSync(temporary,'wx',0o600)
  try {
    try {
      writeFileSync(fd,contents)
      fsyncSync(fd)
    } finally { closeSync(fd) }
    renameSync(temporary,path)
    syncPointerDirectory(path)
  } finally {
    rmSync(temporary,{force:true})
  }
}

// Within a process this also orders requests waiting on async archive validation.
const mutationTails = new Map<string, Promise<void>>()
function serializePointer<T>(path: string, operation: () => Promise<T>): Promise<T> {
  const result = (mutationTails.get(path) ?? Promise.resolve()).then(operation)
  const tail = result.then(() => undefined, () => undefined)
  mutationTails.set(path, tail)
  void tail.then(() => { if (mutationTails.get(path) === tail) mutationTails.delete(path) })
  return result
}

function readPointer(path: string): ActivePointerRecord | null {
  try { return parsePointer(JSON.parse(readFileSync(path, 'utf8'))) }
  catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return null
    throw error
  }
}

function assertPointerDigests(profileDigest: string, markDigest?: string): void {
  if (!SHA256.test(profileDigest)) throw new Error('pointer: expected sha256 profile digest')
  if (markDigest !== undefined && !SHA256.test(markDigest)) throw new Error('pointer: expected sha256 mark digest')
}

/** Durable active harness profile pointer with confirmed activate and revert. */
export class ActiveHarnessPointer implements ActiveProfilePointer {
  private constructor(
    private readonly path: string,
    private readonly store: ModelHarnessProfileStore,
    private state: ActivePointerRecord | null,
  ) {}

  static async open(path: string, store: ModelHarnessProfileStore): Promise<ActiveHarnessPointer> {
    const canonical = resolve(path)
    const state = readPointer(canonical)
    const pointer = new ActiveHarnessPointer(canonical, store, state)
    if (state) await pointer.validateActive()
    return pointer
  }

  get active(): ActivePointerRecord | null {
    return this.state === null ? null : { ...this.state }
  }

  /** Read the current pointer record from the canonical path. */
  readCurrent(): ActivePointerRecord | null {
    return readPointer(this.path)
  }

  /** Load the active profile after integrity verification. */
  async activeProfile(): Promise<ModelHarnessProfile | null> {
    if (!this.state) return null
    return this.store.resolveByDigest(this.state.profileDigest)
  }

  /**
   * Atomically activate a verified archive, optionally under a current ledger reservation.
   * @param profileDigest Archived profile identity.
   * @param markDigest Exact verification mark, if this is a gate promotion.
   * @param publication Preconditions for a gate-owned pointer write.
   * @returns The record published by this operation.
   */
  async activate(profileDigest: string, markDigest?: string, publication?: PointerPublication): Promise<ActivePointerRecord> {
    return this.mutate(profileDigest, markDigest, publication, current => {
      const same = current?.profileDigest === profileDigest
      const revertDigest = same ? current.revertDigest : current?.profileDigest
      const revertMarkDigest = same ? current.revertMarkDigest : current?.markDigest
      return {
        version: 1, profileDigest,
        ...(markDigest === undefined ? {} : { markDigest }),
        ...(revertDigest === undefined ? {} : { revertDigest }),
        ...(revertMarkDigest === undefined ? {} : { revertMarkDigest }),
      }
    })
  }

  /** Restore the last confirmed profile only if the observed pointer remains unchanged. */
  async revert(): Promise<ActivePointerRecord> {
    return serializePointer(this.path, async () => {
      const observed = readPointer(this.path)
      if (!observed?.revertDigest) throw new Error('revert: no confirmed profile to restore')
      const { revertDigest, revertMarkDigest } = observed
      await this.store.resolveForPublication(revertDigest)
      return this.publish(observed, undefined, () => this.restored(revertDigest, revertMarkDigest))
    })
  }

  /**
   * Restore an exact archived state after a durable host rollback decision; removes undo history.
   * @param profileDigest Previously confirmed revision, verified before the atomic pointer write.
   * @param markDigest Its existing verification mark, when known; never a new acceptance.
   * @param publication Preconditions for a gate-owned pointer write.
   * @returns The restored state; repeating the same restore does not create a reverse rollback target.
   */
  async restore(profileDigest: string, markDigest?: string, publication?: PointerPublication): Promise<ActivePointerRecord> {
    return this.mutate(profileDigest, markDigest, publication, () => this.restored(profileDigest, markDigest))
  }

  private restored(profileDigest: string, markDigest?: string): ActivePointerRecord {
    return { version: 1, profileDigest, ...(markDigest === undefined ? {} : { markDigest }) }
  }

  private mutate(
    profileDigest: string, markDigest: string | undefined, publication: PointerPublication | undefined,
    derive: (current: ActivePointerRecord | null) => ActivePointerRecord,
  ): Promise<ActivePointerRecord> {
    return serializePointer(this.path, async () => {
      assertPointerDigests(profileDigest, markDigest)
      await this.store.resolveForPublication(profileDigest)
      return this.publish(publication?.expectedActive, publication, derive)
    })
  }

  private publish(
    expected: ActivePointerRecord | null | undefined, publication: PointerPublication | undefined,
    derive: (current: ActivePointerRecord | null) => ActivePointerRecord,
  ): ActivePointerRecord {
    const reservation = publication?.ledger.holdCurrentTip(publication.expectedTip)
    try {
      const current = readPointer(this.path)
      const serialized = JSON.stringify(current)
      if (expected !== undefined && serialized !== JSON.stringify(expected)) {
        throw new Error('pointer: active record changed before publication')
      }
      const next = derive(current)
      const contents = JSON.stringify(next)
      if (contents !== serialized) writeAtomically(this.path, `${contents}\n`)
      // A retry after a successful rename but failed directory sync still needs the barrier.
      else if (process.platform !== 'win32') {
        const existing = openSync(this.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
        try { fsyncSync(existing) } finally { closeSync(existing) }
        syncPointerDirectory(this.path)
      }
      this.state = next
      return { ...next }
    } finally {
      reservation?.[Symbol.dispose]()
    }
  }

  private async validateActive(): Promise<void> {
    if (!this.state) return
    try {
      await this.store.resolveByDigest(this.state.profileDigest)
    } catch (error) {
      if (error instanceof ProfileMismatchError) {
        throw new ProfileMismatchError(error.reason, `profile-mismatch: ${error.message}`)
      }
      throw new ProfileMismatchError('invalid-pointer', 'Active pointer references an unavailable profile')
    }
  }
}

/** Stable pointer filename for one canonical identity key. */
export function pointerPath(storeRoot: string, identityKey: string): string {
  const digest = createHash('sha256').update(identityKey, 'utf8').digest('hex')
  return join(storeRoot, 'pointers', `${digest}.json`)
}
