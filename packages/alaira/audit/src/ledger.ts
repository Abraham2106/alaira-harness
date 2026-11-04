import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { isAbsolute, dirname } from 'node:path'
import { mkdir, open, lstat } from 'node:fs/promises'
import { z } from 'zod'
import { brandString } from '@deepseek-ai/dsh-brand'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { AuditFact, AuditRecord,AuditOperationId,AuditActorId } from './types.ts'

const label=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/)
const Fact=z.strictObject({
  operation:label.transform(value=>brandString<AuditOperationId>(value)),
  actor:label.transform(value=>brandString<AuditActorId>(value)),session:label.transform(SessionId).optional(),action:label,policy:label,
  origin:z.enum(['local','remote','evaluation','unknown']),phase:z.enum(['decision','approval','outcome']),
  result:z.enum(['allow','ask','deny','success','failure','cancelled','unavailable']),
})
const RecordSchema=z.strictObject({
  version:z.literal(1),sequence:z.number().int().positive().safe(),at:z.iso.datetime(),
  previous:z.string().regex(/^[a-f0-9]{64}$/),digest:z.string().regex(/^[a-f0-9]{64}$/),fact:Fact,
})
const genesis='0'.repeat(64)
function digest(sequence:number,at:string,previous:string,fact:AuditFact):string{
  return createHash('sha256').update(JSON.stringify({ version:1,sequence,at,previous,fact })).digest('hex')
}

/** Host-owned append ledger; callers never receive its connection or mutation primitives. */
export class AuditLedger {
  private closed=false
  private constructor(private readonly db:DatabaseSync,private readonly maximum:number){}

  /**
   * Open one append-only schema, rejecting incompatible versions and corrupted retained records.
   * @param path Absolute owner-controlled file path; never a path supplied by a model.
   * @param maximum Maximum retained records before admission fails closed.
   * @returns Ledger whose owner must close it; no file is removed or rewritten on failure.
   */
  static async open(path:string,maximum:number):Promise<AuditLedger>{
    if(!isAbsolute(path)||!Number.isSafeInteger(maximum)||maximum<1||maximum>=Number.MAX_SAFE_INTEGER){
      throw new Error('Invalid audit storage policy')
    }
    await mkdir(dirname(path),{ recursive:true,mode:0o700 })
    try{const file=await open(path,'wx',0o600);await file.close()}
    catch(error){if(!(error instanceof Error)||!('code'in error)||error.code!=='EEXIST')throw error}
    if(!(await lstat(path)).isFile()||(await lstat(path)).isSymbolicLink())throw new Error('Audit storage must be a regular owned file')
    const db=new DatabaseSync(path)
    try{
      db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF')
      const row=db.prepare('PRAGMA user_version').get()
      if(row?.user_version!==0&&row?.user_version!==1)throw new Error('Unsupported audit schema version')
      db.exec(`
        CREATE TABLE IF NOT EXISTS audit_records(sequence INTEGER PRIMARY KEY, record TEXT NOT NULL) STRICT;
        CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_records BEGIN
          SELECT RAISE(ABORT,'audit records are append-only'); END;
        CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_records BEGIN
          SELECT RAISE(ABORT,'audit records are append-only'); END;
        PRAGMA user_version=1;
      `)
      const ledger=new AuditLedger(db,maximum)
      ledger.read()
      return ledger
    }catch(error){db.close();throw error}
  }

  /**
   * Append a strict, content-free fact in an immediate SQLite transaction.
   * @param input Host-authored observation; extra fields and free-form payloads are rejected.
   * @returns Committed envelope; write errors prevent authorization from being published.
   */
  append(input:AuditFact):AuditRecord{
    this.assertOpen()
    const fact=Fact.parse(input)
    this.db.exec('BEGIN IMMEDIATE')
    try{
      const records=this.read()
      if(records.length>=this.maximum)throw new Error('Audit retention bound reached; host maintenance required')
      const sequence=records.length+1,previous=records.at(-1)?.digest??genesis,at=new Date().toISOString()
      const record:AuditRecord={ version:1,sequence,at,previous,digest:digest(sequence,at,previous,fact),fact }
      this.db.prepare('INSERT INTO audit_records(sequence,record) VALUES(?,?)').run(sequence,JSON.stringify(record))
      this.db.exec('COMMIT')
      return record
    }catch(error){this.db.exec('ROLLBACK');throw error}
  }

  /**
   * Validate and return retained records; gaps, altered content or unsupported schema fail closed.
   * @returns Detached records in commit order, including incomplete decisions without invented outcomes.
   */
  read():AuditRecord[]{
    this.assertOpen()
    const rows=this.db.prepare('SELECT sequence,record FROM audit_records ORDER BY sequence LIMIT ?').all(this.maximum+1)
    if(rows.length>this.maximum)throw new Error('Audit ledger exceeds configured retention bound')
    const records:AuditRecord[]=[]
    for(const row of rows){
      if(typeof row.record!=='string')throw new Error('Invalid audit envelope')
      const record=RecordSchema.parse(JSON.parse(row.record))
      const sequence=records.length+1,previous=records.at(-1)?.digest??genesis
      if(row.sequence!==sequence||record.sequence!==sequence||record.previous!==previous
        ||record.digest!==digest(sequence,record.at,previous,record.fact))throw new Error('Audit ledger integrity check failed')
      records.push(record)
    }
    return records
  }

  /** Close only this owner's connection; idempotent and never deletes retained data. */
  close():void{if(!this.closed){this.closed=true;this.db.close()}}
  private assertOpen():void{if(this.closed)throw new Error('Audit ledger is closed')}
}
