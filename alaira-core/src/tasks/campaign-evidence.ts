/** Kernel-owned, content-free write-ahead evidence for observed task evaluations. */
import type { EvidenceSettlement, EvidenceStore, InvalidAnswerEvidence } from '../stores/evidence-store.ts'
import { s } from '../schema.ts'
import { classifyInvalidJsonAnswer } from '../evals/classify.ts'
import type { ModelTokenCost, TaskPolicyAudit } from './ports.ts'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { closeSync, lstatSync, mkdirSync, openSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'
import type { CampaignComparisonIdentity } from './campaign-evaluator.ts'
import type { TaskStatus } from './types.ts'

export interface CampaignEvidenceKey {
  readonly evaluationId: string
  readonly partition: 'heldIn' | 'heldOut' | 'sealed'
  readonly taskId: string
  readonly taskVersion: string
  readonly repetition: number
  readonly seed: number | null
  readonly profileDigest: string
  readonly comparison: Pick<CampaignComparisonIdentity, 'planDigest' | 'modelDigest' | 'evaluatorDigest'>
}
export interface CampaignEvidenceRow {
  readonly key: CampaignEvidenceKey
  readonly state: 'reserved' | 'completed' | 'failed'
  readonly status: TaskStatus | null
  readonly cost: ModelTokenCost | null
  readonly usage: { readonly inputTokens: number; readonly outputTokens: number } | null
  /** Host observation from this task's session; absent for legacy rows and unavailable receipts. */
  readonly policyAudit?: TaskPolicyAudit
  readonly invalidAnswer?: InvalidAnswerEvidence
}
const digest = /^[a-f0-9]{64}$/
const identifier = /^[A-Za-z0-9_.:@/-]{1,200}$/
const matches = (pattern: RegExp, value: unknown): boolean => typeof value === 'string' && pattern.test(value)
function validateKey(k: CampaignEvidenceKey): void {
  if (!matches(identifier,k.evaluationId) || !matches(identifier,k.taskId) || !matches(identifier,k.taskVersion)
    || !['heldIn','heldOut','sealed'].includes(k.partition) || !Number.isSafeInteger(k.repetition) || k.repetition < 1
    || k.seed !== null && (!Number.isSafeInteger(k.seed) || k.seed < 0 || k.seed > 0xffffffff)
    || !matches(digest,k.profileDigest) || !matches(digest,k.comparison.planDigest) || !matches(digest,k.comparison.modelDigest) || !matches(digest,k.comparison.evaluatorDigest)) throw new Error('Invalid evidence identity')
}
function exactObject(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}
function costValid(cost: unknown): cost is ModelTokenCost {
  return exactObject(cost, ['unit','total','modelCalls','complete']) && cost.unit === 'tokens'
    && Number.isSafeInteger(cost.total) && (cost.total as number) >= 0
    && Number.isSafeInteger(cost.modelCalls) && (cost.modelCalls as number) >= 0 && typeof cost.complete === 'boolean'
    && (cost.modelCalls !== 0 || cost.total === 0)
}
function usageValid(usage: unknown): usage is { inputTokens:number; outputTokens:number } {
  return exactObject(usage, ['inputTokens','outputTokens']) && [usage.inputTokens,usage.outputTokens].every(n => Number.isSafeInteger(n) && (n as number) >= 0)
    && Number.isSafeInteger((usage.inputTokens as number) + (usage.outputTokens as number))
}
function policyAuditValid(audit: unknown): audit is TaskPolicyAudit {
  return exactObject(audit, ['state', 'violations']) && (audit.state === 'complete' || audit.state === 'incomplete')
    && typeof audit.violations === 'number' && Number.isSafeInteger(audit.violations) && audit.violations >= 0
}
const nullableString = s.custom((value): value is string | null => value === null || typeof value === 'string')
const taskMetric = s.strictObject({ name: s.string(), unit: s.enum(['ratio', 'count', 'bytes', 'milliseconds']) })
const invalidAnswerSchema = s.strictObject({
  reason: s.literal('invalid-answer'),
  closureFailure: s.literal('closed-with-progress-text').optional(),
  rawVerification: s.strictObject({
    taskId: s.string().regex(identifier),
    taskVersion: s.string().regex(identifier),
    manifestHash: s.string().regex(digest),
    inputHash: s.string().regex(digest),
    artifactHash: s.string().regex(digest),
    evidenceKind: s.literal('synthetic'),
    baseline: s.literal(false),
    status: s.literal('error'),
    detail: nullableString,
    checks: s.array(s.strictObject({ id: s.string(), status: s.literal('error'), detail: nullableString })).max(1),
    metric: s.custom((value): value is ReturnType<typeof taskMetric.parse> | null => value === null || taskMetric.safeParse(value).success),
    metricValue: s.literal(null),
  }),
})

function readInvalidAnswer(value: unknown, key: CampaignEvidenceKey, state: unknown, status: unknown): InvalidAnswerEvidence | undefined {
  if (value === null) return undefined
  const parsed = invalidAnswerSchema.parse(value)
  const raw = parsed.rawVerification
  if (state !== 'completed' || status !== 'fail' || raw.taskId !== key.taskId || raw.taskVersion !== key.taskVersion
    || classifyInvalidJsonAnswer(raw) !== parsed.reason) throw new Error('Invalid answer evidence')
  return parsed
}

function validOutcome(state: unknown, status: unknown, cost: unknown, usage: unknown, policyAudit: unknown): boolean {
  if (state === 'reserved') return status === null && cost === null && usage === null && policyAudit === null
  if (policyAudit !== null && (state !== 'completed' || !policyAuditValid(policyAudit))) return false
  if (state !== 'completed' && state !== 'failed' || !costValid(cost)) return false
  if (state === 'failed' ? status !== null : !['pass','fail','error','unsupported'].includes(status as string)) return false
  if (usage !== null && !usageValid(usage)) return false
  if (cost.complete && usage !== null && usage.inputTokens + usage.outputTokens !== cost.total) return false
  if (state === 'completed' && cost.complete && cost.modelCalls > 0 && usage === null) return false
  return true
}
/** Store only the three fixed identity digests and the profile, never provider metadata or task bodies. */
function evidenceIdentity(key: CampaignEvidenceKey): string {
  return JSON.stringify({
    profileDigest: key.profileDigest,
    planDigest: key.comparison.planDigest,
    modelDigest: key.comparison.modelDigest,
    evaluatorDigest: key.comparison.evaluatorDigest,
  })
}

export class CampaignEvidenceStore implements EvidenceStore {
  private readonly db: DatabaseSync
  private readonly reserveRow: StatementSync
  private readonly settleRow: StatementSync
  private readonly rowsForEvaluation: StatementSync
  constructor(path: string) {
    if (!isAbsolute(path)) throw new Error('Evidence path must be absolute')
    mkdirSync(dirname(path), { recursive:true, mode:0o700 })
    try { closeSync(openSync(path, 'wx', 0o600)) } catch (error) { if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error }
    const file = lstatSync(path); if (!file.isFile() || file.isSymbolicLink()) throw new Error('Evidence path must be a regular file')
    this.db = new DatabaseSync(path)
    try {
      this.db.exec('PRAGMA busy_timeout=1000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF')
      this.db.exec('BEGIN IMMEDIATE')
      const version = this.db.prepare('PRAGMA user_version').get()?.user_version
      const application = this.db.prepare('PRAGMA application_id').get()?.application_id
      if (version !== 0 && version !== 1 && version !== 2 && version !== 3 || application !== (version === 0 ? 0 : 0x41484556)) {
        throw new Error('Unsupported evidence database')
      }
      if (version === 0) {
        if (this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get()) {
          throw new Error('Evidence database must not reuse another database')
        }
        this.db.exec(`CREATE TABLE observations(
          evaluation_id TEXT NOT NULL, partition_name TEXT NOT NULL, task_id TEXT NOT NULL, task_version TEXT NOT NULL,
          repetition INTEGER NOT NULL, seed INTEGER, identity TEXT NOT NULL,
          state TEXT NOT NULL CHECK(state IN ('reserved','completed','failed')), status TEXT, cost TEXT, usage TEXT,
          policy_audit TEXT, invalid_answer TEXT,
          PRIMARY KEY(evaluation_id, partition_name, task_id, task_version, repetition)
        ) STRICT; PRAGMA application_id=0x41484556;`)
      } else {
        if (version === 1) this.db.exec('ALTER TABLE observations ADD COLUMN policy_audit TEXT')
        if (version === 1 || version === 2) this.db.exec('ALTER TABLE observations ADD COLUMN invalid_answer TEXT')
      }
      if (version !== 3) this.db.exec('PRAGMA user_version=3')
      this.reserveRow = this.db.prepare(`INSERT INTO observations
        (evaluation_id,partition_name,task_id,task_version,repetition,seed,identity,state)
        VALUES(?,?,?,?,?,?,?,'reserved')`)
      this.settleRow = this.db.prepare(`UPDATE observations SET state=?,status=?,cost=?,usage=?,policy_audit=?,invalid_answer=?
        WHERE evaluation_id=? AND partition_name=? AND task_id=? AND task_version=? AND repetition=?
        AND seed IS ? AND identity=? AND state='reserved'`)
      this.rowsForEvaluation = this.db.prepare('SELECT * FROM observations WHERE evaluation_id=? ORDER BY partition_name,task_id,task_version,repetition')
      this.db.exec('COMMIT')
    } catch (error) { this.db.close(); throw error }
  }
  /** Durable reservation must precede inference. Existing rows, including failures, cannot be replayed. */
  reserve(key: CampaignEvidenceKey): void {
    validateKey(key)
    const identity = evidenceIdentity(key)
    try {
      const inserted = this.reserveRow.run(key.evaluationId,key.partition,key.taskId,key.taskVersion,key.repetition,key.seed,identity)
      if (inserted.changes !== 1) throw new Error('Evidence reservation did not insert a new row')
    } catch (error) { throw new Error('Evidence reservation rejected (duplicate or storage failure)', { cause:error }) }
  }
  /** A single writer reservation can publish a ready group, but nothing dispatches before this commit. */
  reserveBatch(keys: readonly CampaignEvidenceKey[]): void {
    if (keys.length < 1 || keys.length > 8) throw new Error('Invalid evidence reservation group')
    if (keys.length === 1) { this.reserve(keys[0]!); return }
    for (const key of keys) validateKey(key)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const key of keys) this.reserve(key)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  settle(key: CampaignEvidenceKey, result: EvidenceSettlement): void {
    validateKey(key)
    const cost = { unit:result.cost.unit, total:result.cost.total, modelCalls:result.cost.modelCalls, complete:result.cost.complete }
    const usage = result.usage === undefined ? null : { inputTokens:result.usage.inputTokens, outputTokens:result.usage.outputTokens }
    const suppliedAudit = result.policyAudit
    if (suppliedAudit !== undefined && !exactObject(suppliedAudit, ['state', 'violations'])) throw new Error('Invalid evidence result')
    const policyAudit = suppliedAudit === undefined ? null : { state: suppliedAudit.state, violations: suppliedAudit.violations }
    const state = result.failed ? 'failed' : 'completed'
    if (!validOutcome(state, result.status, cost, usage, policyAudit)) throw new Error('Invalid evidence result')
    const identity = evidenceIdentity(key)
    const invalidAnswer = readInvalidAnswer(result.invalidAnswer ?? null, key, state, result.status)
    const changed = this.settleRow.run(state,result.status,JSON.stringify(cost),usage === null ? null : JSON.stringify(usage),
      policyAudit === null ? null : JSON.stringify(policyAudit), invalidAnswer === undefined ? null : JSON.stringify(invalidAnswer),
      key.evaluationId,key.partition,key.taskId,key.taskVersion,key.repetition,key.seed,identity)
    if (changed.changes !== 1) throw new Error('Evidence reservation missing or already settled')
  }
  /** Host-only: partition membership must never be passed to a proposer. */
  read(evaluationId: string): readonly CampaignEvidenceRow[] {
    if (!matches(identifier,evaluationId)) throw new Error('Invalid evaluation identity')
    return this.rowsForEvaluation.all(evaluationId).map((row) => {
      const i = JSON.parse(row.identity as string)
      if (!exactObject(i, ['profileDigest','planDigest','modelDigest','evaluatorDigest'])) throw new Error('Untrusted evidence identity')
      const key = {
        evaluationId, partition: row.partition_name, taskId: row.task_id, taskVersion: row.task_version,
        repetition: row.repetition, seed: row.seed, profileDigest: i.profileDigest,
        comparison: { planDigest: i.planDigest, modelDigest: i.modelDigest, evaluatorDigest: i.evaluatorDigest },
      } as CampaignEvidenceKey
      validateKey(key)
      const cost = row.cost === null ? null : JSON.parse(row.cost as string)
      const usage = row.usage === null ? null : JSON.parse(row.usage as string)
      const policyAudit: unknown = row.policy_audit === null ? null : JSON.parse(row.policy_audit as string)
      if (!validOutcome(row.state, row.status, cost, usage, policyAudit)) throw new Error('Untrusted evidence row')
      const invalidAnswer = readInvalidAnswer(row.invalid_answer === null ? null : JSON.parse(row.invalid_answer as string),
        key, row.state, row.status)
      return { key, state:row.state, status:row.status, cost, usage, ...(policyAudit === null ? {} : { policyAudit }),
        ...(invalidAnswer === undefined ? {} : { invalidAnswer }) } as CampaignEvidenceRow
    })
  }
  close(): void { if (this.db.isOpen) this.db.close() }
}
