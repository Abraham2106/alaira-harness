/** Durable one-use sealed checkpoint reservations; interrupted queries remain consumed. */
import { DatabaseSync } from 'node:sqlite'
import { closeSync, lstatSync, mkdirSync, openSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'

/** A committed policy or reservation refuses another query before model dispatch. */
export class SealedBudgetError extends Error {
  constructor(readonly code: 'POLICY_CHANGED' | 'CONSUMED' | 'EXHAUSTED', message: string) {
    super(message)
    this.name = 'SealedBudgetError'
  }
}

/** Host-private budget database. Neither task bodies nor model requests are retained. */
export class SealedCheckpointBudget {
  private readonly db: DatabaseSync

  constructor(path: string, private readonly policyDigest: string, private readonly maximum: number) {
    if (!isAbsolute(path) || !/^[a-f0-9]{64}$/.test(policyDigest) || !Number.isSafeInteger(maximum) || maximum < 0) {
      throw new Error('sealed-budget: invalid storage policy')
    }
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    try { closeSync(openSync(path, 'wx', 0o600)) }
    catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error
    }
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('sealed-budget: regular owned file required')
    this.db = new DatabaseSync(path)
    try {
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=1000; PRAGMA trusted_schema=OFF')
      const version = this.db.prepare('PRAGMA user_version').get()?.user_version
      const application = this.db.prepare('PRAGMA application_id').get()?.application_id
      if (version !== 0 && version !== 1 || version === 1 && application !== 0x41534c42 || version === 0 && application !== 0) {
        throw new Error('sealed-budget: unsupported database')
      }
      if (version === 0 && this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get()) {
        throw new Error('sealed-budget: database already has another owner')
      }
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS policy(id INTEGER PRIMARY KEY CHECK(id=1), digest TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS reservations(id TEXT PRIMARY KEY, executionDigest TEXT NOT NULL, at TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS settlements(id TEXT PRIMARY KEY REFERENCES reservations(id), receipt TEXT NOT NULL) STRICT;
        CREATE TRIGGER IF NOT EXISTS policy_no_update BEFORE UPDATE ON policy BEGIN SELECT RAISE(ABORT,'immutable policy'); END;
        CREATE TRIGGER IF NOT EXISTS policy_no_delete BEFORE DELETE ON policy BEGIN SELECT RAISE(ABORT,'immutable policy'); END;
        CREATE TRIGGER IF NOT EXISTS reservation_no_update BEFORE UPDATE ON reservations BEGIN SELECT RAISE(ABORT,'consumed query'); END;
        CREATE TRIGGER IF NOT EXISTS reservation_no_delete BEFORE DELETE ON reservations BEGIN SELECT RAISE(ABORT,'consumed query'); END;
        CREATE TRIGGER IF NOT EXISTS settlement_no_update BEFORE UPDATE ON settlements BEGIN SELECT RAISE(ABORT,'immutable receipt'); END;
        CREATE TRIGGER IF NOT EXISTS settlement_no_delete BEFORE DELETE ON settlements BEGIN SELECT RAISE(ABORT,'immutable receipt'); END;
        PRAGMA user_version=1; PRAGMA application_id=0x41534c42;
      `)
      this.db.exec('BEGIN IMMEDIATE')
      try {
        this.db.prepare('INSERT OR IGNORE INTO policy(id,digest) VALUES(1,?)').run(policyDigest)
        if (this.db.prepare('SELECT digest FROM policy WHERE id=1').get()?.digest !== policyDigest) {
          throw new SealedBudgetError('POLICY_CHANGED', 'sealed-budget: preregistered policy changed')
        }
        this.db.exec('COMMIT')
      } catch (error) {
        this.db.exec('ROLLBACK')
        throw error
      }
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  /**
   * Commit consumption before any external work; no automatic release exists.
   * @param checkpointId Preregistered one-use checkpoint selected by the runner.
   * @param executionDigest Hash binding the actual request, model, evaluator and profile context.
   * @returns Nothing; a duplicate or exhausted query fails before dispatch.
   */
  reserve(checkpointId: string, executionDigest: string): void {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (this.db.prepare('SELECT digest FROM policy WHERE id=1').get()?.digest !== this.policyDigest) {
        throw new SealedBudgetError('POLICY_CHANGED', 'sealed-budget: preregistered policy changed')
      }
      if (this.db.prepare('SELECT id FROM reservations WHERE id=?').get(checkpointId)) {
        throw new SealedBudgetError('CONSUMED', 'sealed-budget: checkpoint already consumed')
      }
      const count = this.db.prepare('SELECT count(*) AS total FROM reservations').get()?.total
      if (typeof count !== 'number' || count >= this.maximum) {
        throw new SealedBudgetError('EXHAUSTED', 'sealed-budget: checkpoint budget exhausted')
      }
      this.db.prepare('INSERT INTO reservations(id,executionDigest,at) VALUES(?,?,?)')
        .run(checkpointId, executionDigest, new Date().toISOString())
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /**
   * Retain the content-free outcome without refunding its reservation.
   * @param checkpointId Already consumed query.
   * @param receipt Serialized numeric/identity outcome constructed by the runner, never model content.
   */
  settle(checkpointId: string, receipt: string): void {
    this.db.prepare('INSERT INTO settlements(id,receipt) VALUES(?,?)').run(checkpointId, receipt)
  }

  /**
   * Read a settled reservation without dispatching or refunding a query.
   * @param checkpointId Exact one-use id.
   * @returns Raw owner receipt and its execution/policy digests; the runner validates the JSON before use.
   */
  read(checkpointId: string): { readonly receipt: string; readonly executionDigest: string; readonly policyDigest: string } {
    const row = this.db.prepare(`SELECT settlements.receipt, reservations.executionDigest FROM reservations
      JOIN settlements USING(id) WHERE id=?`).get(checkpointId)
    if (typeof row?.receipt !== 'string' || typeof row.executionDigest !== 'string' || !/^[a-f0-9]{64}$/.test(row.executionDigest)) {
      throw new Error('sealed-receipt: query has no settled receipt')
    }
    return { receipt: row.receipt, executionDigest: row.executionDigest, policyDigest: this.policyDigest }
  }

  /** Close only this connection; reservations and outcomes remain durable. */
  close(): void { if (this.db.isOpen) this.db.close() }
}
