/** Kernel-owned, content-free write-ahead evidence for observed task evaluations. */
import type { EvidenceStore } from '../stores/evidence-store.ts'
import type { ModelTokenCost } from './ports.ts'
import { DatabaseSync } from 'node:sqlite'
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
}
const digest = /^[a-f0-9]{64}$/
const identifier = /^[A-Za-z0-9_.:@/-]{1,200}$/
function validateKey(k: CampaignEvidenceKey): void {
  if (!identifier.test(k.evaluationId) || !identifier.test(k.taskId) || !identifier.test(k.taskVersion)
    || !['heldIn','heldOut','sealed'].includes(k.partition) || !Number.isSafeInteger(k.repetition) || k.repetition < 1
    || k.seed !== null && (!Number.isSafeInteger(k.seed) || k.seed < 0 || k.seed > 0xffffffff)
    || !digest.test(k.profileDigest) || !digest.test(k.comparison.planDigest) || !digest.test(k.comparison.modelDigest) || !digest.test(k.comparison.evaluatorDigest)) throw new Error('Invalid evidence identity')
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
function validOutcome(state: unknown, status: unknown, cost: unknown, usage: unknown): boolean {
  if (state === 'reserved') return status === null && cost === null && usage === null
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
  constructor(path: string) {
    if (!isAbsolute(path)) throw new Error('Evidence path must be absolute')
    mkdirSync(dirname(path), { recursive:true, mode:0o700 })
    try { closeSync(openSync(path, 'wx', 0o600)) } catch (error) { if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error }
    const file = lstatSync(path); if (!file.isFile() || file.isSymbolicLink()) throw new Error('Evidence path must be a regular file')
    this.db = new DatabaseSync(path)
    try {
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1000')
      const version = this.db.prepare('PRAGMA user_version').get()?.user_version
      const application = this.db.prepare('PRAGMA application_id').get()?.application_id
      if (version !== 0 && version !== 1 || version === 1 && application !== 0x41484556 || version === 0 && application !== 0) throw new Error('Unsupported evidence database')
      if (version === 0 && this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get()) throw new Error('Evidence database must not reuse another database')
      this.db.exec(`CREATE TABLE IF NOT EXISTS observations(
        evaluation_id TEXT NOT NULL, partition_name TEXT NOT NULL, task_id TEXT NOT NULL, task_version TEXT NOT NULL,
        repetition INTEGER NOT NULL, seed INTEGER, identity TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('reserved','completed','failed')), status TEXT, cost TEXT, usage TEXT,
        PRIMARY KEY(evaluation_id, partition_name, task_id, task_version, repetition)
      ) STRICT; PRAGMA user_version=1; PRAGMA application_id=0x41484556;`)
    } catch (error) { this.db.close(); throw error }
  }
  /** Durable reservation must precede inference. Existing rows, including failures, cannot be replayed. */
  reserve(key: CampaignEvidenceKey): void {
    validateKey(key)
    const identity = evidenceIdentity(key)
    try { this.db.prepare('INSERT INTO observations VALUES(?,?,?,?,?,?,?,\'reserved\',NULL,NULL,NULL)').run(key.evaluationId,key.partition,key.taskId,key.taskVersion,key.repetition,key.seed,identity) }
    catch (error) { throw new Error('Evidence reservation rejected (duplicate or storage failure)', { cause:error }) }
  }
  settle(key: CampaignEvidenceKey, result: {
    status: TaskStatus | null
    cost: ModelTokenCost
    usage?: { inputTokens: number; outputTokens: number }
    failed?: boolean
  }): void {
    validateKey(key)
    const cost = { unit:result.cost.unit, total:result.cost.total, modelCalls:result.cost.modelCalls, complete:result.cost.complete }
    const usage = result.usage === undefined ? null : { inputTokens:result.usage.inputTokens, outputTokens:result.usage.outputTokens }
    if (!validOutcome(result.failed ? 'failed' : 'completed', result.status, cost, usage)) throw new Error('Invalid evidence result')
    const identity = evidenceIdentity(key)
    const changed = this.db.prepare("UPDATE observations SET state=?,status=?,cost=?,usage=? WHERE evaluation_id=? AND partition_name=? AND task_id=? AND task_version=? AND repetition=? AND seed IS ? AND identity=? AND state='reserved'")
      .run(result.failed ? 'failed' : 'completed',result.status,JSON.stringify(cost),usage === null ? null : JSON.stringify(usage),key.evaluationId,key.partition,key.taskId,key.taskVersion,key.repetition,key.seed,identity)
    if (changed.changes !== 1) throw new Error('Evidence reservation missing or already settled')
  }
  /** Host-only: partition membership must never be passed to a proposer. */
  read(evaluationId: string): readonly CampaignEvidenceRow[] {
    if (!identifier.test(evaluationId)) throw new Error('Invalid evaluation identity')
    return this.db.prepare('SELECT * FROM observations WHERE evaluation_id=? ORDER BY partition_name,task_id,task_version,repetition').all(evaluationId).map((row) => {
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
      if (!validOutcome(row.state, row.status, cost, usage)) throw new Error('Untrusted evidence row')
      return { key, state:row.state, status:row.status, cost, usage } as CampaignEvidenceRow
    })
  }
  close(): void { if (this.db.isOpen) this.db.close() }
}
