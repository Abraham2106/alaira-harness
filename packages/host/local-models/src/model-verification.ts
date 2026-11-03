/** Reuse successful model integrity checks only while the file's identity is unchanged. */
import type { BigIntStats } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { sha256File } from './library.ts'

/** Library-owned file and expected bytes; size is checked when the record provides it. */
export interface ModelVerificationEntry { path: string; sha256: string; size?: number }

interface Verification { identity: string; digest: string; checked: Promise<void> }

function identity(info: BigIntStats): string {
  if (!info.isFile() || info.isSymbolicLink()) throw new Error('Expected a regular model file')
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
}

/** One owner-local cache entry per path, replaced whenever file metadata or the expected digest changes. */
export class VerifiedModels {
  private readonly files = new Map<string, Verification>()

  /** Verify changed files once; concurrent checks of the same file version share the hash read.
   * @param entry Registered model file and expected SHA-256; omitted size skips only the size comparison.
   * @returns The original model record after its bytes have been verified.
   */
  async verify<T extends ModelVerificationEntry>(entry: T): Promise<T> {
    const path = resolve(entry.path)
    const info = await lstat(path, { bigint: true })
    const version = identity(info)
    if (entry.size !== undefined && info.size !== BigInt(entry.size)) {
      this.files.delete(path)
      throw new Error('Model integrity changed since registration')
    }
    let check = this.files.get(path)
    if (!check || check.identity !== version || check.digest !== entry.sha256) {
      check = { identity: version, digest: entry.sha256, checked: this.check(path, version, entry.sha256) }
      this.files.set(path, check)
    }
    try { await check.checked }
    catch (error) { if (this.files.get(path) === check) this.files.delete(path); throw error }
    return entry
  }

  private async check(path: string, before: string, expected: string): Promise<void> {
    const digest = await sha256File(path)
    if (identity(await lstat(path, { bigint: true })) !== before) throw new Error('Model changed during integrity verification; retry after the file stops changing')
    if (digest !== expected) throw new Error('Model integrity changed since registration')
  }
}
