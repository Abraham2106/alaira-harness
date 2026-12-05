/** Durable cooperative ownership; native cleanup, not elapsed time, authorizes release. */
import { randomUUID } from 'node:crypto'
import { closeSync, lstatSync, mkdirSync, openSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

export interface NativeClaim { readonly id: string; readonly epoch: number }

/** One home-scoped resource shared by this boot's native model slots. No automatic takeover. */
export class NativeModelOwnership {
  private readonly owner = randomUUID()
  private connection: DatabaseSync | undefined
  private closed = false

  constructor(private readonly path: string) {
    if (!isAbsolute(path)) throw new Error('Native ownership storage must be absolute')
  }

  private database(): DatabaseSync {
    if (this.closed) throw new Error('Native ownership is closed')
    if (this.connection) return this.connection
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
    try { closeSync(openSync(this.path, 'wx', 0o600)) }
    catch (error) { if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error }
    const file = lstatSync(this.path)
    if (!file.isFile() || file.isSymbolicLink()) throw new Error('Native ownership requires a regular file')
    // The Web profile registers local models at boot, but only native claims
    // need SQLite. Load it here without making the ownership fence asynchronous.
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
    const db = new DatabaseSync(this.path)
    try {
      db.exec('PRAGMA busy_timeout=1000; PRAGMA synchronous=FULL; BEGIN IMMEDIATE')
      const version = db.prepare('PRAGMA user_version').get()?.user_version
      const application = db.prepare('PRAGMA application_id').get()?.application_id
      if (version !== 0 && version !== 1 || version === 1 && application !== 0x41474c4b || version === 0 && application !== 0) throw new Error('Unsupported native ownership schema')
      if (version === 0 && db.prepare("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()) throw new Error('Native ownership must not reuse another database')
      db.exec(`CREATE TABLE IF NOT EXISTS resource (
        singleton INTEGER PRIMARY KEY CHECK(singleton=1), epoch INTEGER NOT NULL CHECK(epoch>=0),
        owner TEXT, state TEXT NOT NULL CHECK(state IN ('free','owned','quarantined')),
        CHECK((state='free' AND owner IS NULL) OR (state!='free' AND owner IS NOT NULL))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS claims (id TEXT PRIMARY KEY, epoch INTEGER NOT NULL CHECK(epoch>0)) STRICT;
      INSERT OR IGNORE INTO resource VALUES(1,0,NULL,'free');
      PRAGMA application_id=0x41474c4b; PRAGMA user_version=1; COMMIT;`)
      db.exec('PRAGMA journal_mode=WAL')
      this.connection = db
      return db
    } catch (error) { db.close(); throw error }
  }

  private transaction<T>(action: (db: DatabaseSync) => T): T {
    const db = this.database()
    db.exec('BEGIN IMMEDIATE')
    try { const value = action(db); db.exec('COMMIT'); return value }
    catch (error) { db.exec('ROLLBACK'); throw error }
  }

  /** Persist intent before native creation; another boot or uncertain cleanup blocks admission.
   * @returns A fenced claim for one native range. At most two slots belong to one boot.
   */
  claim(): NativeClaim {
    return this.transaction((db) => {
      const row = db.prepare('SELECT epoch,owner,state FROM resource WHERE singleton=1').get()
      if (!row || typeof row.epoch !== 'number' || !Number.isSafeInteger(row.epoch) || row.epoch >= Number.MAX_SAFE_INTEGER) throw new Error('Invalid native ownership epoch')
      if (row.state === 'quarantined') throw new Error('Native model cleanup is unconfirmed; unload its owner before loading again')
      if (row.state !== 'free' && row.owner !== this.owner) throw new Error('Another Harness boot owns native model memory; no automatic takeover is allowed')
      const epoch = row.state === 'free' ? row.epoch + 1 : row.epoch
      if (row.state === 'free') {
        const changed = db.prepare("UPDATE resource SET owner=?,epoch=?,state='owned' WHERE singleton=1 AND state='free' AND epoch=?").run(this.owner, epoch, row.epoch)
        if (changed.changes !== 1) throw new Error('Native ownership changed during admission')
      }
      if (Number(db.prepare('SELECT count(*) AS count FROM claims').get()?.count) >= 2) throw new Error('Native model slot bound reached')
      const claim = Object.freeze({ id: randomUUID(), epoch })
      db.prepare('INSERT INTO claims VALUES(?,?)').run(claim.id, claim.epoch)
      return claim
    })
  }

  private verify(db: DatabaseSync, claim: NativeClaim): void {
    if (!db.prepare('SELECT 1 FROM resource r JOIN claims c ON c.epoch=r.epoch WHERE r.singleton=1 AND r.owner=? AND r.epoch=? AND c.id=?').get(this.owner, claim.epoch, claim.id)) throw new Error('Stale native ownership claim')
  }

  /** Check the exact owner/epoch before reusing a resident native model.
   * @param claim Previously acquired range claim; quarantined owners may only clean up.
   */
  assert(claim: NativeClaim): void {
    const db = this.database()
    this.verify(db, claim)
    if (db.prepare('SELECT state FROM resource WHERE singleton=1').get()?.state !== 'owned') throw new Error('Native model ownership is quarantined; unload before retrying')
  }

  /** Retain exclusion after uncertain creation or teardown; this never grants takeover.
   * @param claim Current claim, including an already quarantined claim.
   */
  quarantine(claim: NativeClaim): void {
    this.transaction((db) => {
      this.verify(db, claim)
      db.prepare("UPDATE resource SET state='quarantined' WHERE singleton=1 AND owner=? AND epoch=?").run(this.owner, claim.epoch)
    })
  }

  /** Release only after the caller confirms its same native range empty and model absent.
   * @param claim Exact current claim; other slots continue excluding other boots.
   */
  release(claim: NativeClaim): void {
    this.transaction((db) => {
      this.verify(db, claim)
      db.prepare('DELETE FROM claims WHERE id=? AND epoch=?').run(claim.id, claim.epoch)
      if (db.prepare('SELECT 1 FROM claims LIMIT 1').get()) return
      db.prepare("UPDATE resource SET owner=NULL,state='free' WHERE singleton=1 AND owner=? AND epoch=?").run(this.owner, claim.epoch)
    })
  }

  /** Close storage without releasing native claims; abandoned ownership remains quarantined. */
  close(): void {
    if (this.closed) return
    if (this.connection) {
      this.connection.prepare("UPDATE resource SET state='quarantined' WHERE owner=?").run(this.owner)
      this.connection.close()
    }
    this.closed = true
  }
}
