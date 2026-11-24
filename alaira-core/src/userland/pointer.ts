import type { ActiveProfilePointer } from '../stores/profile-store.ts'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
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

async function writeAtomically(path: string, contents: string): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`
  await mkdir(dirname(path), { recursive: true })
  try {
    await writeFile(temporary, contents, { flag: 'wx', mode: 0o600 })
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true })
  }
}

/** Durable active harness profile pointer with confirmed activate and revert. */
export class ActiveHarnessPointer implements ActiveProfilePointer {
  private constructor(
    private readonly path: string,
    private readonly store: ModelHarnessProfileStore,
    private state: ActivePointerRecord | null,
  ) {}

  static async open(path: string, store: ModelHarnessProfileStore): Promise<ActiveHarnessPointer> {
    let state: ActivePointerRecord | null = null
    try {
      state = parsePointer(JSON.parse(await readFile(path, 'utf8')))
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error
    }
    const pointer = new ActiveHarnessPointer(path, store, state)
    if (state) await pointer.validateActive()
    return pointer
  }

  get active(): ActivePointerRecord | null {
    return this.state === null ? null : { ...this.state }
  }

  /** Load the active profile after integrity verification. */
  async activeProfile(): Promise<ModelHarnessProfile | null> {
    if (!this.state) return null
    return this.store.resolveByDigest(this.state.profileDigest)
  }

  /** Atomically activate a profile digest, optionally binding a verification mark. */
  async activate(profileDigest: string, markDigest?: string): Promise<ActivePointerRecord> {
    if (!SHA256.test(profileDigest)) throw new Error('activate: expected sha256 profile digest')
    if (markDigest !== undefined && !SHA256.test(markDigest)) throw new Error('activate: expected sha256 mark digest')
    await this.store.resolveByDigest(profileDigest)
    const previous = this.state?.profileDigest
    const sameProfile = previous === profileDigest
    const revertDigest = sameProfile ? this.state?.revertDigest : previous ?? this.state?.revertDigest
    const revertMarkDigest = sameProfile ? this.state?.revertMarkDigest : this.state?.markDigest
    const next: ActivePointerRecord = {
      version: 1,
      profileDigest,
      ...(markDigest === undefined ? {} : { markDigest }),
      ...(revertDigest === undefined ? {} : { revertDigest }),
      ...(revertMarkDigest === undefined ? {} : { revertMarkDigest }),
    }
    await writeAtomically(this.path, `${JSON.stringify(next)}\n`)
    this.state = next
    return { ...next }
  }

  /** Restore the last confirmed profile digest before the current activation. */
  async revert(): Promise<ActivePointerRecord> {
    if (!this.state?.revertDigest) throw new Error('revert: no confirmed profile to restore')
    return this.restore(this.state.revertDigest, this.state.revertMarkDigest)
  }

  /**
   * Restore an exact archived state after a durable host rollback decision; removes undo history.
   * @param profileDigest Previously confirmed revision, verified before the atomic pointer write.
   * @param markDigest Its existing verification mark, when known; never a new acceptance.
   * @returns The restored state; repeating the same restore does not create a reverse rollback target.
   */
  async restore(profileDigest: string, markDigest?: string): Promise<ActivePointerRecord> {
    if (!SHA256.test(profileDigest)) throw new Error('restore: expected sha256 profile digest')
    if (markDigest !== undefined && !SHA256.test(markDigest)) throw new Error('restore: expected sha256 mark digest')
    await this.store.resolveByDigest(profileDigest)
    const next: ActivePointerRecord = {
      version: 1,
      profileDigest,
      ...(markDigest === undefined ? {} : { markDigest }),
    }
    if (this.state?.profileDigest === profileDigest && this.state.markDigest === markDigest && this.state.revertDigest === undefined) {
      return { ...this.state }
    }
    await writeAtomically(this.path, `${JSON.stringify(next)}\n`)
    this.state = next
    return { ...next }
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
