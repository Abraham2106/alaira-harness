/** Cordis row placeholder; ledger I/O is owned by {@link SelfImprovingHarness} until explicitly enabled. */
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

declare module '@deepseek-ai/cordis' {
  interface Context { alairaExperimentLedgerConfig: ExperimentLedgerHost }
}

export interface ExperimentLedgerHostConfig {
  readonly enabled: boolean
  readonly path: string
  readonly maxRecords: number
}

export class ExperimentLedgerHost extends Service {
  static Config = z.object({
    enabled: z.boolean().default(false),
    path: z.string(),
    maxRecords: z.number().step(1).min(1).default(4096),
  })

  readonly enabled: boolean
  readonly path: string
  readonly maxRecords: number

  constructor(ctx: Context, config: ExperimentLedgerHostConfig) {
    super(ctx, 'alairaExperimentLedgerConfig')
    this.enabled = config.enabled ?? false
    this.path = config.path
    this.maxRecords = config.maxRecords
  }
}

export default ExperimentLedgerHost
