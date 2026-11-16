/** Cordis row placeholder; durable profile storage stays host-owned until enabled. */
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

declare module '@deepseek-ai/cordis' {
  interface Context { alairaUserlandHost: UserlandHost }
}

export interface UserlandHostConfig {
  readonly enabled: boolean
  readonly profilesDirectory: string
}

export class UserlandHost extends Service {
  static Config = z.object({
    enabled: z.boolean().default(false),
    profilesDirectory: z.string().default(''),
  })

  readonly enabled: boolean
  readonly profilesDirectory: string | undefined

  constructor(ctx: Context, config: UserlandHostConfig) {
    super(ctx, 'alairaUserlandHost')
    this.enabled = config.enabled ?? false
    this.profilesDirectory = config.profilesDirectory.length > 0 ? config.profilesDirectory : undefined
  }
}

export default UserlandHost
