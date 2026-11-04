/** Local host audit storage, separate from Session transcripts and telemetry. */
import { Context,Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { open } from 'node:fs/promises'
import { dirname,join } from 'node:path'
import { createHash } from 'node:crypto'
import { AuditLedger } from './ledger.ts'
import type { AuditConfig,AuditFact,AuditRecord,AuditStatus } from './types.ts'
export type * from './types.ts'

declare module '@deepseek-ai/cordis' { interface Context { alairaAudit:Audit } }

/** Host-only audit capability; no remote RPC, tool or network exporter is registered. */
export class Audit extends Service {
  static Config:z<AuditConfig>=z.object({ path:z.string().required(),maxRecords:z.number().required() })
  private readonly ledger:Promise<AuditLedger>
  constructor(ctx:Context,private readonly config:AuditConfig){
    super(ctx,'alairaAudit')
    this.ledger=AuditLedger.open(config.path,config.maxRecords)
    ctx.effect(async()=>{const ledger=await this.ledger;return()=>{ledger.close()}})
  }
  /**
   * Commit a host observation before returning authorization or an outcome.
   * @param fact Strict observation without prompt, arguments, credentials or file content.
   * @returns Committed envelope; failures propagate to the calling operation.
   */
  async append(fact:AuditFact):Promise<AuditRecord>{return (await this.ledger).append(fact)}
  /**
   * Read and verify the retained log through the host capability.
   * @returns Ordered detached records; corruption fails without deleting evidence.
   */
  async read():Promise<AuditRecord[]>{return (await this.ledger).read()}

  /** Inspect capacity and unfinished effects without replaying them or modifying historical facts.
   * @returns Verified chain head and operations requiring host reconciliation; admission grants are not actions.
   */
  async status():Promise<AuditStatus>{
    const records=await this.read(),pending=new Set<AuditFact['operation']>()
    for(const { fact } of records){
      if(fact.action==='session-admission')continue
      if(fact.phase==='outcome'&&fact.result==='unavailable')pending.add(fact.operation)
      else if(fact.phase==='outcome'||fact.result==='deny'||fact.result==='cancelled')pending.delete(fact.operation)
      else pending.add(fact.operation)
    }
    return {
      records:records.length,capacity:this.config.maxRecords,remaining:this.config.maxRecords-records.length,
      head:records.at(-1)?.digest??'0'.repeat(64),reconciliation:[...pending],
    }
  }

  /** Export one verified snapshot beside the database through the trusted host capability only.
   * @param name New basename ending in .jsonl; existing files are never overwritten.
   * @returns Snapshot count and checksum after flush; no live records are removed or rotated.
   */
  async exportSnapshot(name:string):Promise<{ records:number;sha256:string }>{
    if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\.jsonl$/.test(name))throw new Error('Invalid audit export basename')
    const records=await this.read(),contents=records.map(record=>JSON.stringify(record)+'\n').join('')
    const file=await open(join(dirname(this.config.path),name),'wx',0o600)
    try{await file.writeFile(contents,'utf8');await file.sync()}finally{await file.close()}
    return { records:records.length,sha256:createHash('sha256').update(contents).digest('hex') }
  }
}
export default Audit
