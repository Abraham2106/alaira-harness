/** Cordis row placeholder; worktree proposer wiring stays off until enabled. */
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

declare module '@deepseek-ai/cordis' {
  interface Context { alairaProposerHost: ProposerHost }
}

export interface ProposerHostConfig {
  readonly enabled: boolean
}

export class ProposerHost extends Service {
  static Config = z.object({
    enabled: z.boolean().default(false),
  })

  readonly enabled: boolean

  constructor(ctx: Context, config: ProposerHostConfig) {
    super(ctx, 'alairaProposerHost')
    this.enabled = config.enabled ?? false
  }
}

export default ProposerHost
