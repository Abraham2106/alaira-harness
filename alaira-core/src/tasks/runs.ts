/** Durable CPU-container run admission; no GPU ownership or automatic effect replay. */
import { DatabaseSync } from 'node:sqlite'
import { randomUUID,createHash } from 'node:crypto'
import { dirname,isAbsolute } from 'node:path'
import { mkdirSync,openSync,closeSync,lstatSync } from 'node:fs'
import type { IsolatedResult,EvaluationRun } from './types.ts'
import type { DockerEvaluationRunner } from './isolation.ts'

/** Transactional queue for isolated CPU work. Quarantine prevents admission of another run. */
export class EvaluationRuns {
  private readonly db:DatabaseSync
  private readonly maximum:number
  constructor(path:string,maximum=10000){
    if(!isAbsolute(path)||!Number.isSafeInteger(maximum)||maximum<1)throw new Error('Invalid run storage policy')
    this.maximum=maximum
    mkdirSync(dirname(path),{ recursive:true,mode:0o700 })
    try{closeSync(openSync(path,'wx',0o600))}
    catch(error){if(!(error instanceof Error)||!('code'in error)||error.code!=='EEXIST')throw error}
    if(!lstatSync(path).isFile()||lstatSync(path).isSymbolicLink())throw new Error('Run storage must be a regular owned file')
    this.db=new DatabaseSync(path)
    try{
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=1000')
      const version=this.db.prepare('PRAGMA user_version').get()?.user_version
      const application=this.db.prepare('PRAGMA application_id').get()?.application_id
      if(version!==0&&version!==1||version===1&&application!==0x4148524e||version===0&&application!==0){
        throw new Error('Unsupported evaluation run schema')
      }
      if(version===0&&this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get()){
        throw new Error('Run storage must not reuse another database')
      }
      this.db.exec(`CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY, epoch INTEGER NOT NULL CHECK(epoch>=0),
        state TEXT NOT NULL CHECK(state IN ('queued','acquiring','running','completed','failed','cancelled','unsupported','quarantined')),
        task TEXT NOT NULL, scriptHash TEXT NOT NULL, created INTEGER NOT NULL,
        priority TEXT NOT NULL CHECK(priority IN ('user','background')),container TEXT,
        outputHash TEXT,exitCode INTEGER,cleanupConfirmed INTEGER NOT NULL CHECK(cleanupConfirmed IN (0,1)),
        interruption TEXT CHECK(interruption IN ('cancelled','deadline','output-limit'))
      ) STRICT; PRAGMA user_version=1; PRAGMA application_id=0x4148524e;`)
    }catch(error){this.db.close();throw error}
  }

  /** Persist intent without retaining script text, credentials or stdout.
   * @param task Exact versioned task reference supplied by the host.
   * @param script Candidate data; only its checksum is persisted.
   * @param priority User work can pass pending background work, with a bounded five-second aging window.
   * @returns Queued record; no resource has been acquired.
   */
  enqueue(task:string,script:string,priority:'user'|'background'='background'):EvaluationRun{
    if(!/^[A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+$/.test(task)||task.length>200||Buffer.byteLength(script)>65536){
      throw new Error('Invalid evaluation intent')
    }
    const id=randomUUID()
    this.db.exec('BEGIN IMMEDIATE')
    try{
      const count=this.db.prepare('SELECT count(*) AS count FROM runs').get()?.count
      if(typeof count!=='number'||count>=this.maximum)throw new Error('Run retention bound reached; host maintenance required')
      this.db.prepare('INSERT INTO runs(id,epoch,state,task,scriptHash,created,priority,cleanupConfirmed) VALUES(?,0,?,?,?,?,?,1)')
        .run(id,'queued',task,this.hash(script),Date.now(),priority)
      this.db.exec('COMMIT')
    }catch(error){this.db.exec('ROLLBACK');throw error}
    return this.get(id)
  }

  /** Claim exactly one pending CPU-container run through an immediate transaction.
   * @param expectedId If provided, claim only when this run is next; never acquire someone else's work.
   * @returns A new epoch, or undefined while busy, empty or a different run is next.
   */
  claim(expectedId?:string):EvaluationRun|undefined{
    this.db.exec('BEGIN IMMEDIATE')
    try{
      if(this.db.prepare("SELECT id FROM runs WHERE state IN ('acquiring','running','quarantined') LIMIT 1").get()){
        this.db.exec('COMMIT');return undefined
      }
      const row=this.db.prepare("SELECT id FROM runs WHERE state='queued' ORDER BY created+CASE priority WHEN 'background' THEN 5000 ELSE 0 END,rowid LIMIT 1").get()
      if(!row){this.db.exec('COMMIT');return undefined}
      if(typeof row.id!=='string')throw new Error('Invalid retained run identity')
      if(expectedId!==undefined&&row.id!==expectedId){this.db.exec('COMMIT');return undefined}
      this.db.prepare("UPDATE runs SET state='acquiring',epoch=epoch+1,cleanupConfirmed=0 WHERE id=? AND state='queued'").run(row.id)
      this.db.exec('COMMIT');return this.get(row.id)
    }catch(error){this.db.exec('ROLLBACK');throw error}
  }

  /** Execute only the exact claimed script; save the container identity before native creation.
   * @param lease Current claim; stale epochs cannot launch or settle work.
   * @param script Must match the durable intent hash.
   * @param runner Host-configured isolation backend.
   * @param signal Caller cancellation; native cleanup completes before settlement.
   * @returns Observed result; uncertainty remains quarantined without automatic retry.
   */
  async execute(
    lease:EvaluationRun,
    script:string,
    runner:Pick<DockerEvaluationRunner,'run'>,
    signal?:AbortSignal,
    timeoutMs=30000,
  ):Promise<IsolatedResult>{
    const owner={ id:lease.id,epoch:lease.epoch },actual=this.get(owner.id)
    if(actual.epoch!==owner.epoch||actual.state!=='acquiring')throw new Error('Stale run epoch')
    if(actual.scriptHash!==this.hash(script))throw new Error('Candidate does not match the durable intent')
    const started=this.db.prepare("UPDATE runs SET state='running' WHERE id=? AND epoch=? AND state='acquiring'").run(owner.id,owner.epoch)
    if(started.changes!==1)throw new Error('Stale run epoch')
    let result:IsolatedResult
    try{
      result=await runner.run(script,signal,timeoutMs,(name)=>{this.reserve(owner,name)})
    }catch(error){
      // A missing native observation cannot establish that this range is empty.
      const current=this.get(owner.id)
      if(current.epoch===owner.epoch&&current.state==='running')this.quarantine(current)
      throw error
    }
    const state=result.cleanupConfirmed?result.status:'quarantined'
    const updated=this.db.prepare("UPDATE runs SET state=?,outputHash=?,exitCode=?,cleanupConfirmed=?,interruption=? WHERE id=? AND epoch=? AND state='running'")
      .run(state,this.hash(result.stdout),result.exitCode,result.cleanupConfirmed?1:0,result.interruption,owner.id,owner.epoch)
    if(updated.changes!==1)throw new Error('Run ownership changed; result requires reconciliation')
    return result
  }

  /** Cancel only an unclaimed intent; never releases an active or quarantined range.
   * @param id Host-assigned run identity.
   * @returns Whether this call changed the pending record.
   */
  cancelQueued(id:string):boolean{
    return this.db.prepare("UPDATE runs SET state='cancelled' WHERE id=? AND state='queued'").run(id).changes===1
  }

  /** Read a detached durable record; opening a second connection never takes over an active owner.
   * @param id Host-assigned run UUID.
   * @returns Record without candidate source or output content.
   */
  get(id:string):EvaluationRun{
    const row=this.db.prepare('SELECT * FROM runs WHERE id=?').get(id)
    if(!row)throw new Error('Unknown evaluation run')
    return Object.freeze({ ...row,cleanupConfirmed:row.cleanupConfirmed===1 }) as unknown as EvaluationRun
  }

  /** Fence an interrupted run without claiming that its process stopped or its resource became free.
   * @param lease Exact observed epoch; compare-and-swap rejects another owner's update.
   */
  quarantine(lease:EvaluationRun):void{
    const changed=this.db.prepare("UPDATE runs SET epoch=epoch+1,state='quarantined',cleanupConfirmed=0 WHERE id=? AND epoch=? AND state IN ('acquiring','running')")
      .run(lease.id,lease.epoch)
    if(changed.changes!==1)throw new Error('Stale run epoch')
  }

  /** Close only this connection; does not kill processes, erase records or release quarantine. */
  close():void{if(this.db.isOpen)this.db.close()}
  private hash(value:string):string{return createHash('sha256').update(value).digest('hex')}
  private reserve(lease:Pick<EvaluationRun,'id'|'epoch'>,name:string):void{
    const changed=this.db.prepare("UPDATE runs SET container=? WHERE id=? AND epoch=? AND state='running'").run(name,lease.id,lease.epoch)
    if(changed.changes!==1)throw new Error('Stale run epoch')
  }
}
