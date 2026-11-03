/** Explicit test-only Cordis fixture factory; no shipped profile mounts it. */
import { Context, Service } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { DriverId } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { ContentBlock, StreamChunk } from '@deepseek-ai/dsh-llm'
import { ScriptedAgentDriver, ScriptedModelDriver, type ScriptStep } from './scripted.ts'

declare module '@deepseek-ai/cordis' { interface Context { scriptedDrivers: ScriptedDrivers } }
export type { ScriptStep } from './scripted.ts'

/** Creates synthetic drivers and binds their registration/cleanup to the fixture plugin's fiber. */
export class ScriptedDrivers extends Service {
  static inject = ['alairaDrivers']
  constructor(private readonly owner: Context) { super(owner, 'scriptedDrivers') }
  /**
   * Create and register one model fixture, without running it.
   * @param id Unique test registry identity and provider route.
   * @param script Bounded synthetic output and termination steps.
   * @returns Fixture with observable resource counters.
   */
  model(id: DriverId, script: readonly ScriptStep<StreamChunk>[]): ScriptedModelDriver {
    const driver = new ScriptedModelDriver(id, script)
    this.owner.effect(() => this.owner.alairaDrivers.registerModel(driver))
    return driver
  }
  /**
   * Create and register one agent fixture, without starting a turn.
   * @param id Unique test registry identity and provider route.
   * @param script Bounded synthetic output and termination steps.
   * @returns Fixture preserving owned-run disposal and upstream result semantics.
   */
  agent(id: DriverId, script: readonly ScriptStep<ContentBlock>[]): ScriptedAgentDriver {
    const driver = new ScriptedAgentDriver(id, script)
    this.owner.effect(() => this.owner.alairaDrivers.registerAgent(driver))
    return driver
  }
}
export default ScriptedDrivers
