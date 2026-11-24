/**
 * Default event sink: one JSON object per line in a file under the evaluator root (ADR-D6). Writes are appended
 * synchronously so that events survive a crash in the same order as the journal steps they mirror.
 */
import { appendFileSync, closeSync, lstatSync, mkdirSync, openSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'
import { isPublishable, type CampaignEvent } from './catalog.ts'
import type { CampaignEventSink } from './sink.ts'

export class JsonlEventSink implements CampaignEventSink {
  private readonly descriptor: number
  private closed = false

  /** @param path Absolute file path; created with owner-only permissions, never a symbolic link. */
  constructor(readonly path: string) {
    if (!isAbsolute(path)) throw new Error('event-sink: absolute path required')
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    this.descriptor = openSync(path, 'a', 0o600)
    if (lstatSync(path).isSymbolicLink()) {
      closeSync(this.descriptor)
      throw new Error('event-sink: path must not be a symbolic link')
    }
  }

  publish(event: CampaignEvent): void {
    if (this.closed) return
    if (!isPublishable(event)) throw new Error('event-sink: event carries a forbidden attribute')
    appendFileSync(this.descriptor, `${JSON.stringify(event)}\n`)
  }

  async flush(): Promise<void> {}

  close(): void {
    if (this.closed) return
    this.closed = true
    closeSync(this.descriptor)
  }
}
