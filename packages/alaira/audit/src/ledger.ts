import { DatabaseSync,type StatementSync } from 'node:sqlite'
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
  version:z.literal(1),sequence:z.number().int().positive(),at:z.iso.datetime(),
  previous:z.string().regex(/^[a-f0-9]{64}$/),digest:z.string().regex(/^[a-f0-9]{64}$/),fact:Fact,
})
const genesis='0'.repeat(64)
function digest(sequence:number,at:string,previous:string,fact:AuditFact):string{
  return createHash('sha256').update(JSON.stringify({ version:1,sequence,at,previous,fact })).digest('hex')
}

const auditSchema=[
  'CREATE TABLE audit_records(sequence INTEGER PRIMARY KEY, record TEXT NOT NULL) STRICT',
  "CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_records BEGIN SELECT RAISE(ABORT,'audit records are append-only'); END",
  "CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_records BEGIN SELECT RAISE(ABORT,'audit records are append-only'); END",
] as const

type AuditPrefix=Pick<AuditRecord,'sequence'|'digest'>
type VerifiedAuditPrefix=AuditPrefix&{ readonly dataVersion:number }

/** Host-owned append ledger; callers never receive its connection or mutation primitives. */
export class AuditLedger {
  #closed=false
  #verified:VerifiedAuditPrefix|undefined
  #observed:AuditPrefix|undefined
  readonly #db:DatabaseSync
  readonly #readRows:StatementSync
  readonly #insert:StatementSync
  readonly #dataVersion:StatementSync
  private constructor(db:DatabaseSync,private readonly maximum:number){
    this.#db=db
    this.#readRows=db.prepare('SELECT sequence,record FROM audit_records ORDER BY sequence LIMIT ?')
    this.#insert=db.prepare('INSERT INTO audit_records(sequence,record) VALUES(?,?)')
    this.#dataVersion=db.prepare('PRAGMA data_version')
  }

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
    const file=await lstat(path)
    if(!file.isFile()||file.isSymbolicLink())throw new Error('Audit storage must be a regular owned file')
    const db=new DatabaseSync(path)
    try{
      db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE')
      const version=db.prepare('PRAGMA user_version').get()?.user_version
      if(version!==0&&version!==1)throw new Error('Unsupported audit schema version')
      if(version===0){
        if(db.prepare("SELECT name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()){
          throw new Error('Cannot initialize audit in a nonempty database')
        }
        for(const sql of auditSchema)db.exec(sql)
        db.exec('PRAGMA user_version=1')
      }
      const ledger=new AuditLedger(db,maximum)
      const last=ledger.scan().at(-1)
      ledger.assertSchema()
      ledger.#verified={ dataVersion:ledger.readDataVersion(),sequence:last?.sequence??0,digest:last?.digest??genesis }
      db.exec('COMMIT')
      ledger.#observed=ledger.#verified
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
    this.#db.exec('BEGIN IMMEDIATE')
    try{
      const dataVersion=this.readDataVersion()
      let tip=this.#verified
      if(tip===undefined||tip.dataVersion!==dataVersion||(this.#observed?.sequence??0)>tip.sequence){
        this.assertSchema()
        const last=this.scan().at(-1)
        tip={ dataVersion,sequence:last?.sequence??0,digest:last?.digest??genesis }
      }
      if(tip.sequence>=this.maximum)throw new Error('Audit retention bound reached; host maintenance required')
      const sequence=tip.sequence+1,previous=tip.digest,at=new Date().toISOString()
      const record:AuditRecord={ version:1,sequence,at,previous,digest:digest(sequence,at,previous,fact),fact }
      if(this.#insert.run(sequence,JSON.stringify(record)).changes!==1)throw new Error('Audit ledger did not append a record')
      this.#db.exec('COMMIT')
      // Remember only scalars after the write; caller mutations cannot change the verified prefix.
      this.#verified={ dataVersion,sequence,digest:record.digest }
      this.#observed=this.#verified
      return record
    }catch(error){this.#db.exec('ROLLBACK');throw error}
  }

  /**
   * Validate and return retained records; gaps, altered content or unsupported schema fail closed.
   * @returns Detached records in commit order, including incomplete decisions without invented outcomes.
   */
  read():AuditRecord[]{
    this.assertOpen()
    this.#db.exec('BEGIN')
    try{
      const records=this.scan()
      this.assertSchema()
      const last=records.at(-1)
      this.#db.exec('COMMIT')
      this.#observed={ sequence:last?.sequence??0,digest:last?.digest??genesis }
      return records
    }catch(error){this.#db.exec('ROLLBACK');throw error}
  }

  private scan():AuditRecord[]{
    const witnessed=this.#observed
    const records:AuditRecord[]=[]
    for(const row of this.#readRows.iterate(this.maximum+1)){
      if(records.length===this.maximum)throw new Error('Audit ledger exceeds configured retention bound')
      if(typeof row.record!=='string')throw new Error('Invalid audit envelope')
      const record=RecordSchema.parse(JSON.parse(row.record))
      const sequence=records.length+1,previous=records.at(-1)?.digest??genesis
      if(row.sequence!==sequence||record.sequence!==sequence||record.previous!==previous
        ||record.digest!==digest(sequence,record.at,previous,record.fact))throw new Error('Audit ledger integrity check failed')
      if(witnessed?.sequence===sequence&&witnessed.digest!==record.digest)throw new Error('Audit ledger observed prefix changed')
      records.push(record)
    }
    if(witnessed!==undefined&&records.length<witnessed.sequence)throw new Error('Audit ledger observed prefix truncated')
    return records
  }

  private readDataVersion():number{
    const dataVersion=this.#dataVersion.get()?.data_version
    if(typeof dataVersion!=='number'||!Number.isSafeInteger(dataVersion))throw new Error('Invalid audit SQLite data version')
    return dataVersion
  }

  private assertSchema():void{
    if(this.#db.prepare('PRAGMA user_version').get()?.user_version!==1)throw new Error('Unsupported audit schema version')
    const rows=this.#db.prepare("SELECT sql FROM sqlite_schema WHERE tbl_name='audit_records' ORDER BY type, name").all()
    if(rows.length!==auditSchema.length||rows.some((row,index)=>
      typeof row.sql!=='string'||row.sql.replace(/\s+/g,' ').trim()!==auditSchema[index])){
      throw new Error('Unexpected audit ledger schema')
    }
  }

  /** Close only this owner's connection; idempotent and never deletes retained data. */
  close():void{if(!this.#closed){this.#closed=true;this.#db.close()}}
  private assertOpen():void{if(this.#closed)throw new Error('Audit ledger is closed')}
}
