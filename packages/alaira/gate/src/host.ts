/** Cordis row placeholder; γ gate evaluation remains library-local until enabled. */
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

declare module '@deepseek-ai/cordis' {
  interface Context { alairaGateHost: GateHost }
}

export interface GateHostConfig {
  readonly enabled: boolean
  readonly rho: number
}

export class GateHost extends Service {
  static Config = z.object({
    enabled: z.boolean().default(false),
    rho: z.number().min(0).default(0.1),
  })

  readonly enabled: boolean
  readonly rho: number

  constructor(ctx: Context, config: GateHostConfig) {
    super(ctx, 'alairaGateHost')
    this.enabled = config.enabled ?? false
    this.rho = config.rho
  }
}

export default GateHost
