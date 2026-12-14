/** Durable SQLite journal for self-improving rounds and crash-safe promotion idempotency. */
import { createHash, type Hash } from 'node:crypto'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { dirname, isAbsolute } from 'node:path'
import { mkdir, lstat, open } from 'node:fs/promises'
import {
  JOURNAL_STEP_NAMES,
  type JournalResumeState,
  type JournalStepName,
  type JournalStepRecord,
  type JournalStore,
} from '../stores/journal-store.ts'
import { deepFreeze } from '../util.ts'

export type { JournalResumeState, JournalStepName, JournalStepRecord } from '../stores/journal-store.ts'

const journalStepNames: ReadonlySet<string> = new Set(JOURNAL_STEP_NAMES)
const sha256 = /^[a-f0-9]{64}$/
const genesis = '0'.repeat(64)
const applicationId = 0x41484a52
const journalSchema = [
  ['journal_no_delete', `CREATE TRIGGER journal_no_delete BEFORE DELETE ON journal_steps BEGIN
    SELECT RAISE(ABORT,'journal steps are append-only'); END`],
  ['journal_no_update', `CREATE TRIGGER journal_no_update BEFORE UPDATE ON journal_steps BEGIN
    SELECT RAISE(ABORT,'journal steps are append-only'); END`],
  ['journal_promotions', `CREATE TABLE journal_promotions(
    promotion_key TEXT PRIMARY KEY,
    round_number INTEGER NOT NULL,
    committed_at TEXT NOT NULL
  ) STRICT`],
  ['journal_steps', `CREATE TABLE journal_steps(
    sequence INTEGER PRIMARY KEY,
    record TEXT NOT NULL
  ) STRICT`],
] as const
const canonicalSql = (sql: string) => sql.replace(/\s+/g, ' ').trim()

function assertJournalSchema(db: DatabaseSync): void {
  const rows = db.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all()
  if (rows.length !== journalSchema.length || rows.some((row, index) => {
    const [name, sql] = journalSchema[index]!
    return row.name !== name || typeof row.sql !== 'string' || canonicalSql(row.sql) !== canonicalSql(sql)
  })) throw new Error('journal-untrusted: unexpected schema')
}

function inspectJournalDatabase(db: DatabaseSync): { version: 0 | 1; legacy: boolean } {
  const version = db.prepare('PRAGMA user_version').get()?.user_version
  const application = db.prepare('PRAGMA application_id').get()?.application_id
  if ((version !== 0 && version !== 1) || (application !== 0 && application !== applicationId)
    || version === 0 && application !== 0) throw new Error('journal-untrusted: unexpected database identity')
  if (version === 1) assertJournalSchema(db)
  else if (db.prepare("SELECT name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()) {
    throw new Error('journal-untrusted: cannot initialize a nonempty database')
  }
  return { version, legacy: application === 0 }
}

function stepDigest(sequence: number, campaignId: string, roundNumber: number, step: string, payload: string, at: string): string {
  return createHash('sha256').update(JSON.stringify({ sequence, campaignId, roundNumber, step, payload, at })).digest('hex')
}

function objectRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

interface JournalPrefix {
  readonly sequence: number
  readonly rolling: Hash
}

interface VerifiedJournalPrefix extends JournalPrefix {
  readonly dataVersion: number
}

/** Append-only loop journal; promotions are keyed to avoid duplicates after crash. */
export class SelfImprovingJournal implements JournalStore {
  #closed = false
  #verified: VerifiedJournalPrefix | undefined
  #observed: JournalPrefix | undefined
  readonly #db: DatabaseSync
  readonly #readRows: StatementSync
  readonly #dataVersion: StatementSync
  readonly #insertStep: StatementSync
  readonly #findPromotion: StatementSync
  readonly #insertPromotion: StatementSync
  readonly #listPromotions: StatementSync

  private constructor(db: DatabaseSync) {
    this.#db = db
    this.#readRows = db.prepare('SELECT sequence,record FROM journal_steps ORDER BY sequence')
    this.#dataVersion = db.prepare('PRAGMA data_version')
    this.#insertStep = db.prepare('INSERT INTO journal_steps(sequence,record) VALUES(?,?)')
    this.#findPromotion = db.prepare('SELECT round_number FROM journal_promotions WHERE promotion_key = ?')
    this.#insertPromotion = db.prepare(`INSERT INTO journal_promotions(promotion_key,round_number,committed_at)
      VALUES(?,?,?) ON CONFLICT(promotion_key) DO NOTHING`)
    this.#listPromotions = db.prepare('SELECT promotion_key FROM journal_promotions ORDER BY promotion_key')
  }

  /** Verify a current journal without creating a missing file or migrating evidence. */
  static async readSnapshot(path: string): Promise<JournalStepRecord[]> {
    if (!isAbsolute(path)) throw new Error('journal-path: absolute path required')
    if (!(await lstat(path)).isFile()) throw new Error('journal-path: must be a regular file')
    const db = new DatabaseSync(path, { readOnly: true })
    try {
      db.exec('PRAGMA trusted_schema=OFF; BEGIN')
      const journal = new SelfImprovingJournal(db)
      journal.#assertDatabaseIdentity()
      return journal.#scanRows().records
    } finally { db.close() }
  }

  /** Open a journal; adopt only matching legacy tables and verify every retained step. */
  static async open(path: string): Promise<SelfImprovingJournal> {
    if (!isAbsolute(path)) throw new Error('journal-path: absolute path required')
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    try {
      const file = await open(path, 'wx', 0o600)
      await file.close()
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error
    }
    const file = await lstat(path)
    if (!file.isFile() || file.isSymbolicLink()) throw new Error('journal-path: must be a regular file')
    const db = new DatabaseSync(path)
    try {
      db.exec('PRAGMA busy_timeout=1000')
      inspectJournalDatabase(db)
      db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE')
      const { version, legacy } = inspectJournalDatabase(db)
      if (version === 0) {
        for (const [, sql] of [...journalSchema].reverse()) db.exec(sql)
        db.exec('PRAGMA user_version=1')
      }
      if (legacy) db.exec(`PRAGMA application_id=${applicationId}`)
      const journal = new SelfImprovingJournal(db)
      const snapshot = journal.#scanRows()
      journal.#verified = { dataVersion: journal.#readDataVersion(), sequence: snapshot.records.length, rolling: snapshot.rolling }
      journal.#observed = journal.#verified
      db.exec('COMMIT')
      return journal
    } catch (error) {
      db.close()
      throw error
    }
  }

  appendStep(campaignId: string, roundNumber: number, step: JournalStepName, payload: Record<string, unknown> = {}): JournalStepRecord {
    if (typeof campaignId !== 'string' || !Number.isSafeInteger(roundNumber) || roundNumber < 1 || !journalStepNames.has(step)) {
      throw new Error('journal-payload: invalid step identity')
    }
    if (Object.hasOwn(payload, 'digest')) throw new Error('journal-payload: digest is reserved')
    const serializable: unknown = JSON.parse(JSON.stringify(payload))
    if (!objectRecord(serializable) || Object.hasOwn(serializable, 'digest')) throw new Error('journal-payload: invalid payload')
    const payloadText = JSON.stringify(serializable)
    return this.#write(tip => {
      const sequence = tip.sequence + 1
      const at = new Date().toISOString()
      const digest = stepDigest(sequence, campaignId, roundNumber, step, payloadText, at)
      const record: JournalStepRecord = deepFreeze({ sequence, campaignId, roundNumber, step,
        payload: { ...serializable, digest }, at })
      this.#insertStep.run(sequence, JSON.stringify(record))
      return { value: record, tip: { ...tip, sequence, rolling: tip.rolling.copy().update(digest) } }
    })
  }

  readSteps(): JournalStepRecord[] {
    this.#assertOpen()
    if (this.#verified?.dataVersion !== this.#readDataVersion()) this.#assertDatabaseIdentity()
    const snapshot = this.#scanRows()
    this.#observed = { sequence: snapshot.records.length, rolling: snapshot.rolling }
    return snapshot.records
  }

  resumeState(campaignId: string): JournalResumeState | null {
    const last = this.readSteps().findLast(step => step.campaignId === campaignId)
    if (last === undefined) return null
    return Object.freeze({
      campaignId, roundNumber: last.roundNumber, lastStep: last.step, lastPayload: last.payload,
      promotionKeys: this.listPromotionKeys(),
    })
  }

  promotionKey(campaignId: string, roundNumber: number, kind: string, artifactDigest: string): string {
    return createHash('sha256').update(JSON.stringify({ campaignId, roundNumber, kind, artifactDigest })).digest('hex')
  }

  hasPromotion(key: string): boolean {
    this.#assertOpen()
    const row = this.#findPromotion.get(key)
    if (row === undefined) return false
    if (typeof row.round_number !== 'number' || !Number.isSafeInteger(row.round_number) || row.round_number < 1) {
      throw new Error('journal-untrusted: invalid promotion round')
    }
    return true
  }

  commitPromotion(key: string, roundNumber: number): void {
    if (!sha256.test(key) || !Number.isSafeInteger(roundNumber) || roundNumber < 1) throw new Error('journal-promotion: invalid key or round')
    this.#write(tip => {
      this.#insertPromotion.run(key, roundNumber, new Date().toISOString())
      if (this.#findPromotion.get(key)?.round_number !== roundNumber) throw new Error('journal-promotion: round does not match committed key')
      return { value: undefined, tip }
    })
  }

  listPromotionKeys(): string[] {
    this.#assertOpen()
    return this.#listPromotions.all().map(row => {
      if (typeof row.promotion_key !== 'string' || !sha256.test(row.promotion_key)) throw new Error('journal-untrusted: invalid promotion key')
      return row.promotion_key
    })
  }

  lastRoundNumber(campaignId: string): number {
    return this.readSteps().findLast(step => step.campaignId === campaignId)?.roundNumber ?? 0
  }

  close(): void {
    if (!this.#closed) {
      this.#closed = true
      this.#db.close()
    }
  }

  #assertOpen(): void {
    if (this.#closed) throw new Error('Self-improving journal is closed')
  }

  #readDataVersion(): number {
    const version = this.#dataVersion.get()?.data_version
    if (typeof version !== 'number' || !Number.isSafeInteger(version)) throw new Error('journal-untrusted: invalid SQLite data version')
    return version
  }

  #assertDatabaseIdentity(): void {
    if (this.#db.prepare('PRAGMA user_version').get()?.user_version !== 1
      || this.#db.prepare('PRAGMA application_id').get()?.application_id !== applicationId) {
      throw new Error('journal-untrusted: unexpected database identity')
    }
    assertJournalSchema(this.#db)
  }

  #scanRows(): { records: JournalStepRecord[]; rolling: Hash } {
    const records: JournalStepRecord[] = []
    const rolling = createHash('sha256')
    const witnessed = this.#observed
    const expectedPrefix = witnessed?.rolling.copy().digest('hex')
    for (const row of this.#readRows.iterate()) {
      if (typeof row.record !== 'string') throw new Error('journal-untrusted')
      let parsed: unknown
      try { parsed = JSON.parse(row.record) } catch { throw new Error('journal-untrusted') }
      if (!objectRecord(parsed) || !objectRecord(parsed.payload) || typeof parsed.campaignId !== 'string'
        || typeof parsed.roundNumber !== 'number' || !Number.isSafeInteger(parsed.roundNumber) || parsed.roundNumber < 1
        || typeof parsed.at !== 'string' || typeof parsed.step !== 'string' || !journalStepNames.has(parsed.step)) {
        throw new Error('journal-untrusted')
      }
      const sequence = records.length + 1
      const { digest, ...payload } = parsed.payload
      if (row.sequence !== sequence || parsed.sequence !== sequence || typeof digest !== 'string'
        || digest !== stepDigest(sequence, parsed.campaignId, parsed.roundNumber, parsed.step, JSON.stringify(payload), parsed.at)) {
        throw new Error('journal-untrusted')
      }
      rolling.update(digest)
      if (sequence === witnessed?.sequence && rolling.copy().digest('hex') !== expectedPrefix) {
        throw new Error('journal-untrusted: previously verified prefix changed')
      }
      records.push(deepFreeze({ sequence, campaignId: parsed.campaignId, roundNumber: parsed.roundNumber,
        step: parsed.step as JournalStepName, payload: { ...payload, digest }, at: parsed.at }))
    }
    if (witnessed !== undefined && records.length < witnessed.sequence) throw new Error('journal-untrusted: previously verified prefix truncated')
    return { records, rolling }
  }

  #write<T>(operation: (tip: VerifiedJournalPrefix) => { value: T; tip: VerifiedJournalPrefix }): T {
    this.#assertOpen()
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const dataVersion = this.#readDataVersion()
      let tip = this.#verified
      if (tip === undefined || tip.dataVersion !== dataVersion || (this.#observed?.sequence ?? 0) > tip.sequence) {
        this.#assertDatabaseIdentity()
        const snapshot = this.#scanRows()
        tip = { dataVersion, sequence: snapshot.records.length, rolling: snapshot.rolling }
      }
      const written = operation(tip)
      this.#db.exec('COMMIT')
      this.#verified = written.tip
      this.#observed = written.tip
      return written.value
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }
  }
}

export { genesis as journalGenesisDigest }
