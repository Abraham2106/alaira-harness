import type { LedgerStore } from '../stores/ledger-store.ts'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { isAbsolute, dirname, join } from 'node:path'
import { mkdir, open, lstat } from 'node:fs/promises'
import { s, type Infer } from '../schema.ts'

const label=s.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/)
const sha256=s.string().regex(/^[a-f0-9]{64}$/)
const genesis='0'.repeat(64)
const ledgerSchema=[
  "CREATE TABLE experiment_records(sequence INTEGER PRIMARY KEY, record TEXT NOT NULL) STRICT",
  "CREATE TRIGGER experiment_no_delete BEFORE DELETE ON experiment_records BEGIN SELECT RAISE(ABORT,'experiment records are append-only'); END",
  "CREATE TRIGGER experiment_no_update BEFORE UPDATE ON experiment_records BEGIN SELECT RAISE(ABORT,'experiment records are append-only'); END",
]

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

const natural=s.number().int().nonnegative().refine(Number.isSafeInteger,{ message:'expected safe integer' })
const GateCostEvidence=s.strictObject({ total:natural,complete:s.custom((value):value is boolean=>typeof value==='boolean') })

// Gamma-4 rows only, so gamma-3 rows keep their exact bytes: the cost and size inputs that let a decision be replayed.
const GateDecisionEvidence=s.strictObject({
  baselineCost:GateCostEvidence,candidateCost:GateCostEvidence,costAnchor:GateCostEvidence,
  baselineProfileBytes:natural.optional(),candidateProfileBytes:natural.optional(),
  pairedOutcomes:s.strictObject({ improved:natural,worsened:natural }).optional(),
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
  acceptBasis:s.enum(['gain','simpler-or-cheaper']).optional(),
  gateEvidence:GateDecisionEvidence.optional(),
}).refine(entry=>entry.acceptBasis===undefined||entry.decision==='accept'&&entry.gateEvidence!==undefined,{
  message:'Accept basis requires an accepted decision with its evidence',path:['acceptBasis'],
}).refine(entry=>entry.gateEvidence===undefined||entry.decision==='accept'||entry.decision==='reject',{
  message:'Gate evidence requires a gate decision',path:['gateEvidence'],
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
type Tip = Pick<ExperimentRecord, 'sequence' | 'digest'>
type VersionedTip = Tip & { readonly dataVersion: number }

export class ExperimentLedger implements LedgerStore {
  private closed=false
  readonly #db:DatabaseSync
  #verifiedTip:VersionedTip|undefined
  #observed:Tip|undefined
  readonly #rows:StatementSync
  readonly #version:StatementSync
  readonly #insert:StatementSync
  private constructor(db:DatabaseSync,private readonly path:string,private readonly maximum:number){
    this.#db=db
    this.#rows=db.prepare('SELECT sequence,record FROM experiment_records ORDER BY sequence LIMIT ?')
    this.#version=db.prepare('PRAGMA data_version')
    this.#insert=db.prepare('INSERT INTO experiment_records(sequence,record) VALUES(?,?)')
  }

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
    const file=await lstat(path)
    if(!file.isFile()||file.isSymbolicLink())throw new Error('Experiment storage must be a regular owned file')
    const db=new DatabaseSync(path)
    try{
      db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE')
      const version=db.prepare('PRAGMA user_version').get()?.user_version
      if(version!==0&&version!==1)throw new Error('Unsupported experiment schema version')
      if(version===0){
        if(db.prepare("SELECT name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()){
          throw new Error('Cannot initialize experiment ledger in a nonempty database')
        }
        for(const sql of ledgerSchema)db.exec(sql)
        db.exec('PRAGMA user_version=1')
      }
      const ledger=new ExperimentLedger(db,path,maximum)
      const tip=ledger.verifiedWriteTip()
      db.exec('COMMIT')
      ledger.rememberTip(tip.dataVersion,tip)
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
  appendVerificationMarkPayload(mark:VerificationMarkBody,expectedTip?:string):ExperimentRecord{
    const parsed=VerificationMarkBody.parse(mark)
    return this.append({ kind:'verification-mark',mark:parsed },expectedTip)
  }

  /**
   * Append acceptance and its mark in one transaction, relative to the prepared ledger tip.
   * @param entry Host-authorized accepted evaluation.
   * @param input Mark fields before the candidate's sequence is assigned.
   * @param expectedTip Digest observed when the promotion was prepared; concurrent changes refuse the commit.
   * @returns The committed mark body and exact ledger tip; a failed transaction cannot publish only the acceptance.
   */
  appendAcceptanceWithMark(
    entry:ExperimentEntry,input:Omit<VerificationMarkBody,'ledgerSequence'>,expectedTip:string,
  ):{readonly body:VerificationMarkBody;readonly tip:string}{
    this.assertOpen()
    const accepted=parseExperimentEntry(entry)
    if(accepted.decision!=='accept')throw new Error('Verification mark requires an accepted evaluation')
    this.#db.exec('BEGIN IMMEDIATE')
    try{
      const tip=this.verifiedWriteTip()
      if(tip.digest!==expectedTip)throw new Error('Prepared promotion ledger tip changed')
      const candidate=this.appendPrepared({ kind:'candidate',entry:accepted },tip)
      const mark=VerificationMarkBody.parse({ ...input,ledgerSequence:candidate.sequence })
      if(mark.gateVersion!==accepted.gateVersion)throw new Error('Verification mark gate version mismatch')
      const recorded=this.appendPrepared({ kind:'verification-mark',mark },candidate)
      this.#db.exec('COMMIT')
      this.rememberTip(tip.dataVersion,recorded)
      return {body:mark,tip:recorded.digest}
    }catch(error){this.#db.exec('ROLLBACK');throw error}
  }

  /** Hold SQLite's writer reservation until the synchronous pointer publication ends. */
  holdCurrentTip(expectedTip:string):Disposable{
    this.assertOpen()
    this.#db.exec('BEGIN IMMEDIATE')
    try{
      const tip=this.verifiedWriteTip()
      if(tip.digest!==expectedTip)throw new Error('Experiment ledger tip changed before pointer publication')
      this.rememberTip(tip.dataVersion,tip)
      let held=true
      return { [Symbol.dispose]:()=>{
        if(!held)return
        this.#db.exec('ROLLBACK')
        held=false
      } }
    }catch(error){this.#db.exec('ROLLBACK');throw error}
  }

  /** Observe a verified committed tip. This observation is not a writer reservation. */
  readTip():Readonly<Tip>{
    this.assertOpen()
    const tip=this.#verifiedTip
    return tip!==undefined&&tip.dataVersion===this.dataVersion()
      ? {sequence:tip.sequence,digest:tip.digest} : this.snapshot(false).tip
  }

  private dataVersion():number{
    const current=this.#version.get()?.data_version
    if(typeof current!=='number'||!Number.isSafeInteger(current))throw new Error('ledger-untrusted: invalid SQLite data version')
    return current
  }

  private assertSchema():void{
    if(this.#db.prepare('PRAGMA user_version').get()?.user_version!==1)throw new Error('Unsupported experiment schema version')
    const schema=this.#db.prepare("SELECT sql FROM sqlite_schema WHERE tbl_name='experiment_records' ORDER BY type, name").all()
    if(schema.length!==ledgerSchema.length||schema.some((row,index)=>
      typeof row.sql!=='string'||row.sql.replace(/\s+/g,' ').trim()!==ledgerSchema[index])){
      throw new Error('ledger-untrusted: unexpected experiment schema')
    }
  }

  /** In a write transaction the version and checked schema cannot be superseded externally. */
  private verifiedWriteTip():VersionedTip{
    const dataVersion=this.dataVersion()
    if(this.#verifiedTip?.dataVersion===dataVersion)return this.#verifiedTip
    this.assertSchema()
    return {dataVersion,...this.scan(false).tip}
  }

  private rememberTip(dataVersion:number|undefined,tip:Tip):void{
    const {sequence,digest}=tip
    this.#observed={sequence,digest}
    this.#verifiedTip=dataVersion===undefined?undefined:{dataVersion,sequence,digest}
  }

  private appendPrepared(payload:ExperimentPayload,tip:Pick<ExperimentRecord,'sequence'|'digest'>):ExperimentRecord{
    assertNoForbiddenKeys(payload)
    const body=PayloadSchema.parse(payload)
    if(tip.sequence>=this.maximum)throw new Error('Experiment retention bound reached; host maintenance required')
    const sequence=tip.sequence+1,previous=tip.digest,at=new Date().toISOString()
    const record:ExperimentRecord={ version:1,sequence,at,previous,digest:digest(sequence,at,previous,body),payload:body }
    if(this.#insert.run(sequence,JSON.stringify(record)).changes!==1)throw new Error('ledger-untrusted: record not appended')
    return record
  }

  private append(payload:ExperimentPayload,expectedTip?:string):ExperimentRecord{
    this.assertOpen()
    this.#db.exec('BEGIN IMMEDIATE')
    try{
      const tip=this.verifiedWriteTip()
      if(expectedTip!==undefined&&tip.digest!==expectedTip)throw new Error('Experiment ledger tip changed')
      if(payload.kind==='verification-mark'&&payload.mark.ledgerSequence!==tip.sequence)throw new Error('Verification mark sequence mismatch')
      const record=this.appendPrepared(payload,tip)
      this.#db.exec('COMMIT')
      this.rememberTip(tip.dataVersion,record)
      return record
    }catch(error){this.#db.exec('ROLLBACK');throw error}
  }

  /**
   * Validate and return retained records; gaps, altered content or unsupported schema fail closed.
   */
  read():ExperimentRecord[]{
    return this.snapshot(true).records
  }

  private snapshot(retain:boolean):{tip:Tip;records:ExperimentRecord[]}{
    this.assertOpen()
    this.#db.exec('BEGIN')
    try{
      const version=this.dataVersion()
      const value=this.scan(retain)
      this.assertSchema()
      const stable=this.dataVersion()===version
      this.#db.exec('COMMIT')
      this.rememberTip(stable?version:undefined,value.tip)
      return value
    }catch(error){this.#db.exec('ROLLBACK');throw error}
  }

  private scan(retain:boolean):{tip:Tip;records:ExperimentRecord[]}{
    const records:ExperimentRecord[]=[]
    const observed=this.#observed
    let sequence=0,previous=genesis
    for(const row of this.#rows.iterate(this.maximum+1)){
      if(++sequence>this.maximum)throw new Error('Experiment ledger exceeds configured retention bound')
      if(typeof row.record!=='string')throw new Error('ledger-untrusted')
      let parsed:unknown
      try{parsed=JSON.parse(row.record)}catch{throw new Error('ledger-untrusted')}
      const record=RecordSchema.safeParse(parsed)
      if(!record.success)throw new Error('ledger-untrusted')
      const envelope=record.data
      if(row.sequence!==sequence||envelope.sequence!==sequence||envelope.previous!==previous
        ||envelope.digest!==digest(sequence,envelope.at,previous,envelope.payload))throw new Error('ledger-untrusted')
      if(observed?.sequence===sequence&&observed.digest!==envelope.digest){
        throw new Error('ledger-untrusted: observed experiment prefix changed')
      }
      previous=envelope.digest
      if(retain)records.push(envelope)
    }
    if(observed!==undefined&&sequence<observed.sequence)throw new Error('ledger-untrusted: observed experiment prefix truncated')
    return {tip:{sequence,digest:previous},records}
  }

  /** Export one verified snapshot beside the database through the trusted host capability only. */
  async exportSnapshot(name:string):Promise<{ records:number;sha256:string }>{
    if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\.jsonl$/.test(name))throw new Error('Invalid experiment export basename')
    const records=this.read(),contents=records.map(record=>JSON.stringify(record)+'\n').join('')
    const file=await open(join(dirname(this.path),name),'wx',0o600)
    try{await file.writeFile(contents,'utf8');await file.sync()}finally{await file.close()}
    return { records:records.length,sha256:createHash('sha256').update(contents).digest('hex') }
  }

  close():void{if(!this.closed){this.closed=true;this.#db.close()}}
  private assertOpen():void{if(this.closed)throw new Error('Experiment ledger is closed')}
}
