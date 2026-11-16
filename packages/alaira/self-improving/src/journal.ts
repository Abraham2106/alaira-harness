/** Durable SQLite journal for self-improving rounds and crash-safe promotion idempotency. */
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { dirname } from 'node:path'
import { mkdir, lstat, open } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

const JOURNAL_STEP_NAMES = [
  'cost_observation', 'cost_start', 'evaluation_interrupted', 'round_start', 'evaluate', 'evidence', 'propose',
  'candidate_preflight', 'candidate_evaluate', 'candidate_gate', 'merge_build', 'merge_evaluate',
  'merge_revalidate', 'promotion_intent', 'promote', 'keep_profile', 'round_complete', 'campaign_stop',
  'baseline_start', 'baseline_complete', 'baseline_interrupted',
] as const
const journalStepNames: ReadonlySet<string> = new Set(JOURNAL_STEP_NAMES)
export type JournalStepName = typeof JOURNAL_STEP_NAMES[number]

export interface JournalStepRecord {
  readonly sequence: number
  readonly campaignId: string
  readonly roundNumber: number
  readonly step: JournalStepName
  readonly payload: Record<string, unknown>
  readonly at: string
}

export interface JournalResumeState {
  readonly campaignId: string
  readonly roundNumber: number
  readonly lastStep: JournalStepName
  readonly lastPayload: Record<string, unknown>
  readonly promotionKeys: readonly string[]
}

const genesis = '0'.repeat(64)

function stepDigest(sequence: number, campaignId: string, roundNumber: number, step: string, payload: string, at: string): string {
  return createHash('sha256').update(JSON.stringify({ sequence, campaignId, roundNumber, step, payload, at })).digest('hex')
}

/** Append-only loop journal; promotions are keyed to avoid duplicates after crash. */
export class SelfImprovingJournal {
  private closed = false

  private constructor(private readonly db: DatabaseSync) {}

  static async open(path: string): Promise<SelfImprovingJournal> {
    if (!isAbsolute(path)) throw new Error('journal-path: absolute path required')
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    try {
      const file = await open(path, 'wx', 0o600)
      await file.close()
    }
    catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error
    }
    if ((await lstat(path)).isSymbolicLink()) throw new Error('journal-path: must be a regular file')
    const db = new DatabaseSync(path)
    db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      PRAGMA trusted_schema=OFF;
      CREATE TABLE IF NOT EXISTS journal_steps(
        sequence INTEGER PRIMARY KEY,
        record TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS journal_promotions(
        promotion_key TEXT PRIMARY KEY,
        round_number INTEGER NOT NULL,
        committed_at TEXT NOT NULL
      ) STRICT;
      CREATE TRIGGER IF NOT EXISTS journal_no_update BEFORE UPDATE ON journal_steps BEGIN
        SELECT RAISE(ABORT,'journal steps are append-only'); END;
      CREATE TRIGGER IF NOT EXISTS journal_no_delete BEFORE DELETE ON journal_steps BEGIN
        SELECT RAISE(ABORT,'journal steps are append-only'); END;
      PRAGMA user_version=1;
    `)
    return new SelfImprovingJournal(db)
  }

  appendStep(
    campaignId: string,
    roundNumber: number,
    step: JournalStepName,
    payload: Record<string, unknown> = {},
  ): JournalStepRecord {
    this.assertOpen()
    if (Object.hasOwn(payload, 'digest')) throw new Error('journal-payload: digest is reserved')
    const records = this.readSteps()
    const sequence = records.length + 1
    const at = new Date().toISOString()
    const payloadText = JSON.stringify(payload)
    const digest = stepDigest(sequence, campaignId, roundNumber, step, payloadText, at)
    const record: JournalStepRecord = Object.freeze({
      sequence,
      campaignId,
      roundNumber,
      step,
      payload: Object.freeze({ ...payload, digest }),
      at,
    })
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare('INSERT INTO journal_steps(sequence,record) VALUES(?,?)').run(sequence, JSON.stringify(record))
      this.db.exec('COMMIT')
      return record
    }
    catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  readSteps(): JournalStepRecord[] {
    this.assertOpen()
    const rows = this.db.prepare('SELECT sequence,record FROM journal_steps ORDER BY sequence').all()
    const records: JournalStepRecord[] = []
    for (const row of rows) {
      if (typeof row.record !== 'string') throw new Error('journal-untrusted')
      let parsed: unknown
      try {
        parsed = JSON.parse(row.record)
      }
      catch {
        throw new Error('journal-untrusted')
      }
      if (!parsed || typeof parsed !== 'object') throw new Error('journal-untrusted')
      if (!('payload' in parsed) || !parsed.payload || typeof parsed.payload !== 'object' || Array.isArray(parsed.payload)) {
        throw new Error('journal-untrusted')
      }
      if (!('campaignId' in parsed) || typeof parsed.campaignId !== 'string'
        || !('roundNumber' in parsed) || typeof parsed.roundNumber !== 'number' || !Number.isSafeInteger(parsed.roundNumber)
        || parsed.roundNumber < 1 || !('at' in parsed) || typeof parsed.at !== 'string'
        || !('step' in parsed) || typeof parsed.step !== 'string' || !journalStepNames.has(parsed.step)) {
        throw new Error('journal-untrusted')
      }
      const envelope = parsed as JournalStepRecord
      const { digest: storedDigest, ...payload } = envelope.payload
      if (row.sequence !== records.length + 1 || row.sequence !== envelope.sequence
        || storedDigest !== stepDigest(envelope.sequence, envelope.campaignId, envelope.roundNumber, envelope.step,
          JSON.stringify(payload), envelope.at)) throw new Error('journal-untrusted')
      records.push(Object.freeze({
        ...envelope,
        payload: Object.freeze({ ...envelope.payload }),
      }))
    }
    return records
  }

  resumeState(campaignId: string): JournalResumeState | null {
    const steps = this.readSteps().filter(step => step.campaignId === campaignId)
    const last = steps.at(-1)
    if (last === undefined) return null
    const promotionKeys = this.listPromotionKeys()
    return Object.freeze({
      campaignId,
      roundNumber: last.roundNumber,
      lastStep: last.step,
      lastPayload: last.payload,
      promotionKeys,
    })
  }

  promotionKey(campaignId: string, roundNumber: number, kind: string, artifactDigest: string): string {
    return createHash('sha256').update(JSON.stringify({ campaignId, roundNumber, kind, artifactDigest })).digest('hex')
  }

  hasPromotion(key: string): boolean {
    const row = this.db.prepare('SELECT promotion_key FROM journal_promotions WHERE promotion_key = ?').get(key)
    return row !== undefined
  }

  commitPromotion(key: string, roundNumber: number): void {
    this.assertOpen()
    if (this.hasPromotion(key)) return
    const at = new Date().toISOString()
    this.db.prepare('INSERT INTO journal_promotions(promotion_key,round_number,committed_at) VALUES(?,?,?)')
      .run(key, roundNumber, at)
  }

  listPromotionKeys(): string[] {
    const rows = this.db.prepare('SELECT promotion_key FROM journal_promotions ORDER BY promotion_key').all()
    return rows.map(row => String(row.promotion_key))
  }

  lastRoundNumber(campaignId: string): number {
    const steps = this.readSteps().filter(step => step.campaignId === campaignId)
    return steps.at(-1)?.roundNumber ?? 0
  }

  close(): void {
    if (!this.closed) {
      this.closed = true
      this.db.close()
    }
  }

  private assertOpen(): void {
    if (this.closed) throw new Error('Self-improving journal is closed')
  }
}

export { genesis as journalGenesisDigest }
