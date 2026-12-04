import { closeSync, lstatSync, mkdirSync, openSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { s } from '../schema.ts'
import { hashValue } from '../tasks/canonical.ts'
import { deepFreeze } from '../util.ts'
import type { DriftPoint, DriftSeries } from './drift.ts'

const APPLICATION_ID = 0x414c4452
const SCHEMA_VERSION = 1
const sha256 = /^[a-f0-9]{64}$/

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00.000Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

const natural = s.number().int().nonnegative().refine(Number.isSafeInteger, {
  message: 'expected safe integer',
})
const driftPointSchema = s.strictObject({
  date: s.string().refine(isRealDate, { message: 'expected real ISO date' }),
  series: s.enum(['canary', 'live']),
  passed: natural,
  graded: natural,
  unknown: natural,
  contextDigest: s.string().refine(value => value.length > 0, { message: 'expected context digest' }),
  modelDigest: s.string().refine(value => value.length > 0, { message: 'expected model digest' }).optional(),
  profileDigest: s.string().refine(value => value.length > 0, { message: 'expected profile digest' }).optional(),
}).refine(
  value => value.passed <= value.graded && value.unknown <= value.graded - value.passed,
  { message: 'passed and unknown counts exceed graded outcomes' },
)

function isFileExists(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST'
}

function ensureRegularFile(path: string): void {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error('Expected regular drift database file')
  }
}

type Row = Readonly<Record<string, unknown>>

function validatedPoint(value: unknown): DriftPoint {
  return driftPointSchema.parse(value) as DriftPoint
}

function parseRow(row: Row): DriftPoint {
  if (
    typeof row.series !== 'string'
    || typeof row.date !== 'string'
    || typeof row.content_hash !== 'string'
    || typeof row.evidence_digest !== 'string'
    || typeof row.point_json !== 'string'
  ) {
    throw new Error('Invalid persisted drift row')
  }
  if (!sha256.test(row.evidence_digest)) throw new Error('Invalid stored drift evidence digest')

  const point = validatedPoint(JSON.parse(row.point_json))
  if (point.series !== row.series || point.date !== row.date) {
    throw new Error('Stored drift point identity does not match its row')
  }
  const expectedHash = hashValue({ point, evidenceDigest: row.evidence_digest })
  if (expectedHash !== row.content_hash) throw new Error('Stored drift content hash mismatch')
  return deepFreeze(point)
}

export class SqliteDriftStore {
  private readonly db: DatabaseSync

  constructor(path: string) {
    if (!isAbsolute(path)) throw new Error('Drift database path must be absolute')
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    try {
      closeSync(openSync(path, 'wx', 0o600))
    } catch (error) {
      if (!isFileExists(error)) throw error
    }
    ensureRegularFile(path)

    this.db = new DatabaseSync(path)
    try {
      this.db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON')
      this.transaction(() => {
        const version = this.db.prepare('PRAGMA user_version').get()?.user_version
        const application = this.db.prepare('PRAGMA application_id').get()?.application_id
        if (version === SCHEMA_VERSION && application === APPLICATION_ID) return
        const hasObjects = this.db.prepare(
          "SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1",
        ).get()
        if (version !== 0 || application !== 0 || hasObjects) {
          throw new Error('Database belongs to a different application or drift schema')
        }
        this.db.exec([
          "CREATE TABLE drift_points(series TEXT NOT NULL CHECK(series IN ('canary','live')), date TEXT NOT NULL, content_hash TEXT NOT NULL, evidence_digest TEXT NOT NULL, point_json TEXT NOT NULL, PRIMARY KEY(series,date)) STRICT",
          'PRAGMA user_version=' + SCHEMA_VERSION,
          'PRAGMA application_id=' + APPLICATION_ID,
        ].join('; '))
      })
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL')
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  private transaction<T>(operation: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  put(point: DriftPoint, evidenceDigest: string): boolean {
    const validPoint = validatedPoint(point)
    if (!sha256.test(evidenceDigest)) throw new Error('Invalid drift evidence digest')
    const contentHash = hashValue({ point: validPoint, evidenceDigest })
    const pointJson = JSON.stringify(validPoint)

    return this.transaction(() => {
      const inserted = this.db.prepare(
        'INSERT INTO drift_points VALUES(?,?,?,?,?) ON CONFLICT(series,date) DO NOTHING',
      ).run(validPoint.series, validPoint.date, contentHash, evidenceDigest, pointJson)
      if (inserted.changes === 1) return true

      const existing = this.db.prepare(
        'SELECT series,date,content_hash,evidence_digest,point_json FROM drift_points WHERE series=? AND date=?',
      ).get(validPoint.series, validPoint.date)
      if (
        existing?.content_hash === contentHash
        && existing.evidence_digest === evidenceDigest
      ) {
        parseRow(existing)
        return false
      }
      throw new Error('Drift point already exists for this series and date with different evidence')
    })
  }

  list(series: DriftSeries): readonly DriftPoint[] {
    const validSeries = s.enum(['canary', 'live']).parse(series)
    const rows = this.db.prepare(
      'SELECT series,date,content_hash,evidence_digest,point_json FROM drift_points WHERE series=? ORDER BY date',
    ).all(validSeries) as Row[]
    return Object.freeze(rows.map(parseRow))
  }

  close(): void {
    if (this.db.isOpen) this.db.close()
  }
}
