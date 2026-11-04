/** Local host audit storage, separate from Session transcripts and telemetry. */
import { Context,Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { AuditLedger } from './ledger.ts'
import type { AuditConfig,AuditFact,AuditRecord } from './types.ts'
export type * from './types.ts'

declare module '@deepseek-ai/cordis' { interface Context { alairaAudit:Audit } }

/** Host-only audit capability; no remote RPC, tool or network exporter is registered. */
export class Audit extends Service {
  static Config:z<AuditConfig>=z.object({ path:z.string().required(),maxRecords:z.number().required() })
  private readonly ledger:Promise<AuditLedger>
  constructor(ctx:Context,config:AuditConfig){
    super(ctx,'alairaAudit')
    this.ledger=AuditLedger.open(config.path,config.maxRecords)
    ctx.effect(async()=>{const ledger=await this.ledger;return()=>ledger.close()})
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
}
export default Audit
