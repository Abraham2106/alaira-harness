import { randomUUID } from 'node:crypto'
import { closeSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { s } from '../schema.ts'
import { hashValue } from '../tasks/canonical.ts'
import type { CandidateArtifact } from '../tasks/types.ts'
import { deepFreeze } from '../util.ts'
import { meteringEvidenceSchema, reconcilesMetering } from './metering-evidence.ts'
import type { ArtifactStore, EvalRunStore } from './ports.ts'
import type { ExecutionKey, ExecutionRecord } from './types.ts'

const APP_ID = 0x414c4556
const VERSION = 1
const sha256 = /^[a-f0-9]{64}$/
const identifier = s.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$/)
const natural = s.number().int().nonnegative().refine(Number.isSafeInteger, { message: 'expected safe integer' })
const keySchema = s.strictObject({
  runId: identifier, variantKey: identifier, taskId: identifier, taskVersion: identifier,
  repetition: natural.refine(value => value > 0, { message: 'expected positive repetition' }),
})
const tokenCost = s.strictObject({
  unit: s.literal('tokens'), total: natural, modelCalls: natural,
  complete: s.custom((value): value is boolean => typeof value === 'boolean'),
}).refine(value => value.modelCalls > 0 || value.total === 0, { message: 'usage requires a model call' })
const recordSchema = s.strictObject({
  key: keySchema,
  outcome: s.enum(['pass', 'fail', 'unknown', 'infra_error']),
  reason: identifier,
  failedChecks: s.array(s.string()),
  wallMs: s.number().nonnegative(),
  cost: tokenCost,
  metering: meteringEvidenceSchema.optional(),
  usage: s.strictObject({ inputTokens: natural, outputTokens: natural }).optional(),
  billedUsd: s.number().nonnegative().refine(Number.isFinite, { message: 'expected finite billed USD' }).optional(),
  artifactHash: s.string().regex(sha256).optional(),
  judge: s.strictObject({ verdict: s.enum(['correct', 'incorrect', 'unknown']), explanation: s.string() }).optional(),
  judgeCost: tokenCost.optional(),
  judgeBilledUsd: s.number().nonnegative().refine(Number.isFinite, { message: 'expected finite judge billed USD' }).optional(),
  judgeBillingComplete: s.custom((value): value is boolean => typeof value === 'boolean').optional(),
  abandonedAttempts: natural,
}).refine(value => {
  if (!value.usage) return true
  const tokens = value.usage.inputTokens + value.usage.outputTokens
  return Number.isSafeInteger(tokens) && (!value.cost.complete || value.cost.total === tokens)
}, { message: 'usage inconsistent with cost' }).refine(value => value.metering === undefined ||
  reconcilesMetering(value.metering, value.cost.modelCalls, value.cost.total, value.cost.complete, value.usage),
{ message: 'metering inconsistent with cost' }).refine(value => {
  if (value.judgeBilledUsd !== undefined && (!value.judgeCost || value.judgeCost.modelCalls === 0)) return false
  return value.judgeBillingComplete !== true || !value.judgeCost || value.judgeCost.modelCalls === 0 ||
    value.judgeBilledUsd !== undefined
}, { message: 'judge billing inconsistent with judge calls' })

const KEY_SQL = 'run_id=? AND variant_key=? AND task_id=? AND task_version=? AND repetition=?'
function keyValues(key: ExecutionKey): readonly [string, string, string, string, number] {
  const valid = keySchema.parse(key)
  return [valid.runId, valid.variantKey, valid.taskId, valid.taskVersion, valid.repetition]
}

function isFileExists(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST'
}

function ensureRegular(path: string): void {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Expected regular evaluation evidence file')
}

type DatabaseRow = Readonly<Record<string, unknown>>

function parseRow(row: DatabaseRow): ExecutionRecord {
  if (row.state !== 'settled' || typeof row.record !== 'string') throw new Error('Invalid settled evaluation row')
  const record = recordSchema.parse(JSON.parse(row.record))
  const expected = keyValues(record.key)
  if (expected.some((value, index) => value !== [row.run_id, row.variant_key, row.task_id, row.task_version, row.repetition][index]) ||
      record.abandonedAttempts !== row.abandoned) {
    throw new Error('Evaluation evidence key or abandoned-attempt count does not match its row')
  }
  return deepFreeze(record)
}

export class SqliteEvalRunStore implements EvalRunStore {
  private readonly db: DatabaseSync

  constructor(path: string) {
    if (!isAbsolute(path)) throw new Error('Evaluation database path must be absolute')
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    try { closeSync(openSync(path, 'wx', 0o600)) }
    catch (error) { if (!isFileExists(error)) throw error }
    ensureRegular(path)
    this.db = new DatabaseSync(path)
    try {
      this.db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON')
      this.transaction(() => {
        const version = this.db.prepare('PRAGMA user_version').get()?.user_version
        const application = this.db.prepare('PRAGMA application_id').get()?.application_id
        if (version === VERSION && application === APP_ID) return
        if (version !== 0 || application !== 0 || this.db.prepare(
          "SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1",
        ).get()) throw new Error('Database belongs to a different application or evaluation schema')
        this.db.exec([
          'CREATE TABLE runs(run_id TEXT PRIMARY KEY, context_digest TEXT NOT NULL) STRICT',
          "CREATE TABLE executions(run_id TEXT NOT NULL REFERENCES runs(run_id), variant_key TEXT NOT NULL, task_id TEXT NOT NULL, task_version TEXT NOT NULL, repetition INTEGER NOT NULL CHECK(repetition > 0), state TEXT NOT NULL CHECK(state IN ('reserved','settled','reopened')), abandoned INTEGER NOT NULL DEFAULT 0 CHECK(abandoned >= 0), record TEXT, CHECK((state='settled') = (record IS NOT NULL)), PRIMARY KEY(run_id,variant_key,task_id,task_version,repetition)) STRICT",
          'CREATE TABLE test_queries(suite_hash TEXT NOT NULL, run_id TEXT NOT NULL REFERENCES runs(run_id), PRIMARY KEY(suite_hash,run_id)) STRICT',
          'PRAGMA user_version=' + VERSION,
          'PRAGMA application_id=' + APP_ID,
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

  openRun(runId: string, contextDigest: string): void {
    identifier.parse(runId)
    if (!sha256.test(contextDigest)) throw new Error('Invalid evaluation context digest')
    this.db.prepare('INSERT INTO runs VALUES(?,?) ON CONFLICT DO NOTHING').run(runId, contextDigest)
    this.assertRun(runId, contextDigest)
  }

  assertRun(runId: string, contextDigest: string): void {
    const existing = this.db.prepare('SELECT context_digest FROM runs WHERE run_id=?').get(identifier.parse(runId))
    if (!existing) throw new Error('Run has no stored evaluation evidence')
    if (existing.context_digest !== contextDigest) throw new Error('Run identity differs from stored evaluation context')
  }

  reserve(key: ExecutionKey): { readonly abandonedAttempts: number } {
    const row = this.db.prepare([
      "INSERT INTO executions VALUES(?,?,?,?,?,'reserved',0,NULL)",
      "ON CONFLICT DO UPDATE SET state='reserved',",
      "abandoned=executions.abandoned + CASE executions.state WHEN 'reserved' THEN 1 ELSE 0 END",
      "WHERE executions.state IN ('reserved','reopened') RETURNING abandoned",
    ].join(' ')).get(...keyValues(key))
    if (!row) throw new Error('Evaluation key is already settled')
    return Object.freeze({ abandonedAttempts: natural.parse(row.abandoned) })
  }

  settle(record: ExecutionRecord): void {
    const validated = recordSchema.parse(record)
    const result = this.db.prepare(
      "UPDATE executions SET state='settled',record=? WHERE " + KEY_SQL + " AND state='reserved' AND abandoned=?",
    ).run(JSON.stringify(validated), ...keyValues(validated.key), validated.abandonedAttempts)
    if (result.changes !== 1) throw new Error('Evaluation reservation is missing, stale or already settled')
  }

  resolveJudgement(record: ExecutionRecord): void {
    const next = recordSchema.parse(record)
    this.transaction(() => {
      const previous = this.get(next.key)
      if (!previous || (previous.reason !== 'judge-pending' && previous.reason !== 'judge-failed')) {
        throw new Error('No pending judgement for this execution')
      }
      const targets: Readonly<Record<string, ExecutionRecord['outcome']>> = {
        'judge-correct': 'pass', 'judge-incorrect': 'fail', 'judge-unknown': 'unknown',
        'judge-failed': 'infra_error', 'judge-target-missing': 'fail',
      }
      const immutable = (row: ExecutionRecord) => hashValue({
        key: row.key, wallMs: row.wallMs, cost: row.cost, usage: row.usage ?? null, billedUsd: row.billedUsd ?? null,
        artifactHash: row.artifactHash ?? null, failedChecks: row.failedChecks, abandoned: row.abandonedAttempts,
      })
      const judgeCostRegressed = previous.judgeCost !== undefined && (
        next.judgeCost === undefined
        || next.judgeCost.total < previous.judgeCost.total
        || next.judgeCost.modelCalls < previous.judgeCost.modelCalls
        || (!previous.judgeCost.complete && next.judgeCost.complete)
      )
      const judgeBillingRegressed = (previous.judgeBilledUsd !== undefined &&
        (next.judgeBilledUsd === undefined || next.judgeBilledUsd < previous.judgeBilledUsd)) ||
        ((previous.judgeBillingComplete === false || (previous.judgeBillingComplete === undefined &&
          previous.judgeCost !== undefined &&
          (previous.judgeCost.modelCalls > 0 || !previous.judgeCost.complete))) && next.judgeBillingComplete === true)
      if (targets[next.reason] !== next.outcome || immutable(next) !== immutable(previous) ||
          judgeCostRegressed || judgeBillingRegressed ||
          (next.judge ? next.reason !== 'judge-' + next.judge.verdict :
            !['judge-failed', 'judge-target-missing'].includes(next.reason))) {
        throw new Error('Invalid judgement transition')
      }
      this.db.prepare("UPDATE executions SET record=? WHERE " + KEY_SQL + " AND state='settled'")
        .run(JSON.stringify(next), ...keyValues(next.key))
    })
  }

  reopen(key: ExecutionKey): void {
    this.transaction(() => {
      const previous = this.get(key)
      if (previous?.outcome !== 'infra_error' || previous.reason === 'judge-failed') {
        throw new Error('Only a settled infrastructure failure can be reopened; retry judge failures via resolveJudgement')
      }
      this.db.prepare("UPDATE executions SET state='reopened',abandoned=abandoned+1,record=NULL WHERE " + KEY_SQL).run(...keyValues(key))
    })
  }

  get(key: ExecutionKey): ExecutionRecord | null {
    const row = this.db.prepare('SELECT * FROM executions WHERE ' + KEY_SQL).get(...keyValues(key))
    return row?.state === 'settled' ? parseRow(row) : null
  }

  list(runId: string): readonly ExecutionRecord[] {
    return Object.freeze(this.db.prepare(
      "SELECT * FROM executions WHERE run_id=? AND state='settled' ORDER BY variant_key,task_id,task_version,repetition",
    ).all(identifier.parse(runId)).map(parseRow))
  }

  countTestQuery(suiteHash: string, runId: string): number {
    if (!sha256.test(suiteHash)) throw new Error('Invalid evaluation suite digest')
    identifier.parse(runId)
    return this.transaction(() => {
      this.db.prepare('INSERT INTO test_queries VALUES(?,?) ON CONFLICT DO NOTHING').run(suiteHash, runId)
      return this.testQueryCount(suiteHash)
    })
  }

  testQueryCount(suiteHash: string): number {
    if (!sha256.test(suiteHash)) throw new Error('Invalid evaluation suite digest')
    return natural.parse(this.db.prepare('SELECT count(*) AS count FROM test_queries WHERE suite_hash=?').get(suiteHash)?.count)
  }

  close(): void {
    if (this.db.isOpen) this.db.close()
  }
}

function isTextMap(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    Object.values(value).every(entry => typeof entry === 'string')
}

const artifactSchema = s.strictObject({
  text: s.string().optional(),
  files: s.custom(isTextMap).optional(),
  deletedFiles: s.array(s.string()).optional(),
  git: s.strictObject({ status: s.string().optional(), diff: s.string().optional() }).optional(),
}).refine(value => value.deletedFiles !== undefined ? value.files !== undefined
  : value.text !== undefined || value.files !== undefined || value.git !== undefined, {
  message: 'expected candidate artifact',
})

export class FileArtifactStore implements ArtifactStore {
  constructor(private readonly directory: string) {
    if (!isAbsolute(directory)) throw new Error('Evaluation artifact directory must be absolute')
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    if (!lstatSync(directory).isDirectory()) throw new Error('Expected regular artifact directory')
  }

  private filePath(hash: string): string {
    if (!sha256.test(hash)) throw new Error('Invalid artifact hash')
    return join(this.directory, hash + '.json')
  }

  put(hash: string, artifact: CandidateArtifact): void {
    const path = this.filePath(hash)
    const validated = artifactSchema.parse(artifact)
    if (hashValue(validated) !== hash) throw new Error('Artifact content does not match the supplied hash')
    const temporary = join(this.directory, '.' + randomUUID() + '.tmp')
    writeFileSync(temporary, JSON.stringify(validated), { flag: 'wx', mode: 0o600, flush: true })
    try {
      try { linkSync(temporary, path) }
      catch (error) {
        if (!isFileExists(error)) throw error
        if (!this.get(hash)) throw new Error('Concurrent artifact disappeared')
      }
    } finally { unlinkSync(temporary) }
  }

  get(hash: string): CandidateArtifact | null {
    const path = this.filePath(hash)
    if (!lstatSync(path, { throwIfNoEntry: false })) return null
    ensureRegular(path)
    const artifact = artifactSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
    if (hashValue(artifact) !== hash) throw new Error('Stored artifact content does not match its hash')
    return deepFreeze(artifact)
  }
}
