/**
 * Durable round state outside the journal (adapter for {@link CampaignRoundStateStore}). The journal stays content-free
 * and pins each value by the sha256 of its stored bytes; a value whose bytes changed is reported missing.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CampaignRoundStateStore } from './campaign.ts'

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

export class FileRoundStateStore implements CampaignRoundStateStore {
  readonly #dir: string

  constructor(dir: string) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    this.#dir = dir
  }

  write(name: string, value: unknown): string {
    const path = this.#path(name)
    const bytes = Buffer.from(JSON.stringify(value), 'utf8')
    const temporary = `${path}.${process.pid}.tmp`
    writeFileSync(temporary, bytes, { mode: 0o600 })
    renameSync(temporary, path)
    return createHash('sha256').update(bytes).digest('hex')
  }

  read(name: string, digest: string): unknown {
    let bytes: Buffer
    try { bytes = readFileSync(this.#path(name)) } catch { return undefined }
    if (createHash('sha256').update(bytes).digest('hex') !== digest) return undefined
    return JSON.parse(bytes.toString('utf8')) as unknown
  }

  #path(name: string): string {
    if (!NAME.test(name)) throw new Error('round-state: invalid name')
    return join(this.#dir, `${name}.json`)
  }
}
