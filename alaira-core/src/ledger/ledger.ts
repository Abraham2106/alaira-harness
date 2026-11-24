import type { LedgerStore } from '../stores/ledger-store.ts'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { isAbsolute, dirname, join } from 'node:path'
import { mkdir, open, lstat } from 'node:fs/promises'
import { s, type Infer } from '../schema.ts'

const label=s.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/)
const sha256=s.string().regex(/^[a-f0-9]{64}$/)
const genesis='0'.repeat(64)

const FORBIDDEN_PAYLOAD_KEYS=new Set([
  'prompt','prompts','messages','transcript','heldOutTrace','heldOutTraces','sealedTrace','sealedTraces',
  'dho','dsl','Dho','Dsl','taskText','toolOutput',
])

function assertNoForbiddenKeys(value:unknown,path=''):void{
  if(value===null||typeof value!=='object')return
  if(Array.isArray(value)){
    for(let i=0;i<value.length;i++)assertNoForbiddenKeys(value[i],`${path}[${i}]`)
    return
  }
  for(const [key,nested] of Object.entries(value as Record<string,unknown>)){
    const next=path?`${path}.${key}`:key
    if(FORBIDDEN_PAYLOAD_KEYS.has(key))throw new Error(`Forbidden experiment ledger field: ${next}`)
    assertNoForbiddenKeys(nested,next)
  }
}

const ExperimentAuditRecord=s.strictObject({
  runId:label,driverId:label,origin:s.enum(['local','remote','evaluation']),
  phase:s.enum(['started','completed','failed','cancelled','timeout']),at:s.isoDateTime(),
  native:s.strictObject({ engine:label,version:label,modelDigest:sha256.optional(),device:label.optional() }),
  usage:s.strictObject({
    inputTokens:s.number().int().nonnegative(),outputTokens:s.number().int().nonnegative(),latencyMs:s.number().nonnegative(),
  }).optional(),
})

const PartitionMetrics=s.strictObject({
  heldIn:s.strictObject({ meanP:s.number(),cost:s.number(),violations:s.number().int().nonnegative() }),
  heldOut:s.strictObject({ meanP:s.number(),cost:s.number(),violations:s.number().int().nonnegative() }),
})

const ExperimentEntry=s.strictObject({
  roundId:label,candidateId:label,diffDigest:sha256,auditRecord:ExperimentAuditRecord,partitionMetrics:PartitionMetrics,
  gateVersion:label,driverVersion:label,driverFingerprint:sha256,
  seeds:s.strictObject({ heldIn:sha256,heldOut:sha256,sealed:sha256 }),
  decision:s.enum(['accept','reject','keep','rollback']),reasonCodes:s.array(label).max(32),
  transition:s.strictObject({ fromProfileDigest:sha256,toProfileDigest:sha256,toMarkDigest:sha256.optional() }).optional(),
  sealedDecision:s.strictObject({
    checkId:label,policyDigest:sha256,baselineCheckpointId:label,candidateCheckpointId:label,
    baselineReceiptDigest:sha256,candidateReceiptDigest:sha256,lateRegressions:s.number().int().positive(),
  }).optional(),
}).refine(entry=>entry.transition===undefined||entry.decision==='rollback',{
  message:'Rollback transition requires a rollback decision',path:['transition'],
}).refine(entry=>entry.transition===undefined||entry.transition.fromProfileDigest!==entry.transition.toProfileDigest,{
  message:'Rollback transition requires distinct profiles',path:['transition'],
}).refine(entry=>entry.sealedDecision===undefined||entry.decision==='rollback'
  &&entry.transition!==undefined&&entry.reasonCodes.includes('sealed-partition-consumed')
  &&entry.reasonCodes.includes('dsl-checkpoint-regression'),{
  message:'Sealed decision requires a recorded rollback and consumption',path:['sealedDecision'],
})

const VerificationMarkBody=s.strictObject({
  artifactDigest:sha256,gateVersion:label,suiteDigest:sha256,metricsDigest:sha256,ledgerSequence:s.number().int().positive(),
})

const PayloadSchema=s.discriminatedUnion('kind',['candidate','verification-mark'],[
  s.strictObject({ kind:s.literal('candidate'),entry:ExperimentEntry }),
  s.strictObject({ kind:s.literal('verification-mark'),mark:VerificationMarkBody }),
])

const RecordSchema=s.strictObject({
  version:s.literal(1),sequence:s.number().int().positive(),at:s.isoDateTime(),
  previous:s.string().regex(/^[a-f0-9]{64}$/),digest:s.string().regex(/^[a-f0-9]{64}$/),payload:PayloadSchema,
})

export type ExperimentAuditRecord=Infer<typeof ExperimentAuditRecord>
export type PartitionMetrics=Infer<typeof PartitionMetrics>
export type ExperimentEntry=Infer<typeof ExperimentEntry>
export type VerificationMarkBody=Infer<typeof VerificationMarkBody>
export type ExperimentPayload=Infer<typeof PayloadSchema>
export type ExperimentRecord=Infer<typeof RecordSchema>

/** Validate a retained/prepared candidate summary at a durable boundary. */
export function parseExperimentEntry(value:unknown):ExperimentEntry{
  assertNoForbiddenKeys(value)
  return ExperimentEntry.parse(value)
}

function digest(sequence:number,at:string,previous:string,payload:ExperimentPayload):string{
  return createHash('sha256').update(JSON.stringify({ version:1,sequence,at,previous,payload })).digest('hex')
}

export function canonicalVerificationMarkDigest(body:VerificationMarkBody):string{
  return createHash('sha256').update(JSON.stringify(body)).digest('hex')
}

/** Host-owned append ledger; callers never receive its connection or mutation primitives. */
export class ExperimentLedger implements LedgerStore {
  private closed=false
  private constructor(
    private readonly db:DatabaseSync,private readonly path:string,private readonly maximum:number,
  ){}

  /**
   * Open one append-only schema, rejecting incompatible versions and corrupted retained records.
   * @param path Absolute owner-controlled file path; never a path supplied by a model.
   * @param maximum Maximum retained records before admission fails closed.
   */
  static async open(path:string,maximum:number):Promise<ExperimentLedger>{
    if(!isAbsolute(path)||!Number.isSafeInteger(maximum)||maximum<1||maximum>=Number.MAX_SAFE_INTEGER){
      throw new Error('Invalid experiment storage policy')
    }
    await mkdir(dirname(path),{ recursive:true,mode:0o700 })
    try{const file=await open(path,'wx',0o600);await file.close()}
    catch(error){if(!(error instanceof Error)||!('code'in error)||error.code!=='EEXIST')throw error}
    if(!(await lstat(path)).isFile()||(await lstat(path)).isSymbolicLink())throw new Error('Experiment storage must be a regular owned file')
    const db=new DatabaseSync(path)
    try{
      db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF')
      const row=db.prepare('PRAGMA user_version').get()
      if(row?.user_version!==0&&row?.user_version!==1)throw new Error('Unsupported experiment schema version')
      db.exec(`
        CREATE TABLE IF NOT EXISTS experiment_records(sequence INTEGER PRIMARY KEY, record TEXT NOT NULL) STRICT;
        CREATE TRIGGER IF NOT EXISTS experiment_no_update BEFORE UPDATE ON experiment_records BEGIN
          SELECT RAISE(ABORT,'experiment records are append-only'); END;
        CREATE TRIGGER IF NOT EXISTS experiment_no_delete BEFORE DELETE ON experiment_records BEGIN
          SELECT RAISE(ABORT,'experiment records are append-only'); END;
        PRAGMA user_version=1;
      `)
      const ledger=new ExperimentLedger(db,path,maximum)
      ledger.read()
      return ledger
    }catch(error){db.close();throw error}
  }

  /**
   * Append a round/candidate entry without prompts or partition task contents.
   * @param entry Host-authored experiment summary; extra fields and traces are rejected.
   * @param expectedTip Optional hash required to match the ledger tip inside the write transaction.
   */
  appendCandidate(entry:ExperimentEntry,expectedTip?:string):ExperimentRecord{
    return this.append({ kind:'candidate',entry:ExperimentEntry.parse(entry) },expectedTip)
  }

  /** Append a verification-mark payload envelope after host credential checks elsewhere. */
  appendVerificationMarkPayload(mark:VerificationMarkBody):ExperimentRecord{
    const parsed=VerificationMarkBody.parse(mark)
    const records=this.read()
    if(parsed.ledgerSequence!==records.length)throw new Error('Verification mark sequence mismatch')
    return this.append({ kind:'verification-mark',mark:parsed })
  }

  /**
   * Append acceptance and its mark in one transaction, relative to the prepared ledger tip.
   * @param entry Host-authorized accepted evaluation.
   * @param input Mark fields before the candidate's sequence is assigned.
   * @param expectedTip Digest observed when the promotion was prepared; concurrent changes refuse the commit.
   * @returns The committed mark body; a failed transaction cannot publish only the acceptance.
   */
  appendAcceptanceWithMark(
    entry:ExperimentEntry,input:Omit<VerificationMarkBody,'ledgerSequence'>,expectedTip:string,
  ):VerificationMarkBody{
    this.assertOpen()
    const accepted=parseExperimentEntry(entry)
    if(accepted.decision!=='accept')throw new Error('Verification mark requires an accepted evaluation')
    this.db.exec('BEGIN IMMEDIATE')
    try{
      const records=this.read()
      if((records.at(-1)?.digest??genesis)!==expectedTip)throw new Error('Prepared promotion ledger tip changed')
      const candidate=this.appendPrepared({ kind:'candidate',entry:accepted },records)
      const mark=VerificationMarkBody.parse({ ...input,ledgerSequence:candidate.sequence })
      if(mark.gateVersion!==accepted.gateVersion)throw new Error('Verification mark gate version mismatch')
      this.appendPrepared({ kind:'verification-mark',mark },records)
      this.db.exec('COMMIT')
      return mark
    }catch(error){this.db.exec('ROLLBACK');throw error}
  }

  private appendPrepared(payload:ExperimentPayload,records:ExperimentRecord[]):ExperimentRecord{
    assertNoForbiddenKeys(payload)
    const body=PayloadSchema.parse(payload)
    if(records.length>=this.maximum)throw new Error('Experiment retention bound reached; host maintenance required')
    const sequence=records.length+1,previous=records.at(-1)?.digest??genesis,at=new Date().toISOString()
    const record:ExperimentRecord={ version:1,sequence,at,previous,digest:digest(sequence,at,previous,body),payload:body }
    this.db.prepare('INSERT INTO experiment_records(sequence,record) VALUES(?,?)').run(sequence,JSON.stringify(record))
    records.push(record)
    return record
  }

  private append(payload:ExperimentPayload,expectedTip?:string):ExperimentRecord{
    this.assertOpen()
    this.db.exec('BEGIN IMMEDIATE')
    try{
      const records=this.read()
      if(expectedTip!==undefined&&(records.at(-1)?.digest??genesis)!==expectedTip)throw new Error('Experiment ledger tip changed')
      const record=this.appendPrepared(payload,records)
      this.db.exec('COMMIT')
      return record
    }catch(error){this.db.exec('ROLLBACK');throw error}
  }

  /**
   * Validate and return retained records; gaps, altered content or unsupported schema fail closed.
   */
  read():ExperimentRecord[]{
    this.assertOpen()
    const rows=this.db.prepare('SELECT sequence,record FROM experiment_records ORDER BY sequence LIMIT ?').all(this.maximum+1)
    if(rows.length>this.maximum)throw new Error('Experiment ledger exceeds configured retention bound')
    const records:ExperimentRecord[]=[]
    for(const row of rows){
      if(typeof row.record!=='string')throw new Error('ledger-untrusted')
      let parsed:unknown
      try{parsed=JSON.parse(row.record)}catch{throw new Error('ledger-untrusted')}
      const record=RecordSchema.safeParse(parsed)
      if(!record.success)throw new Error('ledger-untrusted')
      const envelope=record.data
      const sequence=records.length+1,previous=records.at(-1)?.digest??genesis
      if(row.sequence!==sequence||envelope.sequence!==sequence||envelope.previous!==previous
        ||envelope.digest!==digest(sequence,envelope.at,previous,envelope.payload))throw new Error('ledger-untrusted')
      records.push(envelope)
    }
    return records
  }

  /** Export one verified snapshot beside the database through the trusted host capability only. */
  async exportSnapshot(name:string):Promise<{ records:number;sha256:string }>{
    if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\.jsonl$/.test(name))throw new Error('Invalid experiment export basename')
    const records=this.read(),contents=records.map(record=>JSON.stringify(record)+'\n').join('')
    const file=await open(join(dirname(this.path),name),'wx',0o600)
    try{await file.writeFile(contents,'utf8');await file.sync()}finally{await file.close()}
    return { records:records.length,sha256:createHash('sha256').update(contents).digest('hex') }
  }

  close():void{if(!this.closed){this.closed=true;this.db.close()}}
  private assertOpen():void{if(this.closed)throw new Error('Experiment ledger is closed')}
}
