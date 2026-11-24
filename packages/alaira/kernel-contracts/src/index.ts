/** Cordis-owned driver discovery; registration never connects, loads weights or grants tool authority. */
import { Context, Service } from '@deepseek-ai/cordis'
import { NamedEntries } from '@deepseek-ai/dsh-scope'
import { DriverError } from './error.ts'
import type { AgentDriver, DriverId, DriverMetadata, ModelDriver } from './types.ts'

export { DriverError } from './error.ts'
export { ModelTokenMeter, type ModelTokenCost } from './model-cost.ts'
export { RoutedModelDriver } from './model-route.ts'
export { RoutedAgentDriver } from './agent-route.ts'
export type * from './types.ts'
export type { DriverFailureCode } from './error.ts'

declare module '@deepseek-ai/cordis' {
  interface Context { alairaDrivers: DriverRegistry }
}

interface Registration<T> { driver: T; closing: boolean }

/** Drivers remain reserved and unavailable if their cleanup cannot confirm resource release. */
export class DriverRegistry extends Service {
  private readonly models = new NamedEntries<Registration<ModelDriver>>(id => new DriverError(`Duplicate model driver: ${id}`, 'INVALID_REQUEST'))
  private readonly agents = new NamedEntries<Registration<AgentDriver>>(id => new DriverError(`Duplicate agent driver: ${id}`, 'INVALID_REQUEST'))

  constructor(ctx: Context) { super(ctx, 'alairaDrivers') }

  /**
   * Register one model driver; the owning plugin attaches the returned cleanup with `ctx.effect`.
   * @param driver Existing adapter operations plus versioned identity and disposal.
   * @returns Idempotent cleanup that removes the entry only after owned resources are released.
   */
  registerModel(driver: ModelDriver): () => Promise<void> { return this.register(this.models, driver, 'model') }

  /**
   * Register one agent driver without starting a task.
   * @param driver Upstream subagent operations plus versioned identity and disposal.
   * @returns Idempotent cleanup to attach to the registering plugin's fiber.
   */
  registerAgent(driver: AgentDriver): () => Promise<void> { return this.register(this.agents, driver, 'agent') }

  /**
   * Resolve an available model driver, without loading it.
   * @param id Host registry identity.
   * @returns Registered implementation; absent or disposing registrations fail visibly.
   */
  model(id: DriverId): ModelDriver { return this.read(this.models, id) }

  /**
   * Resolve an available agent driver, without starting a process.
   * @param id Host registry identity.
   * @returns Registered implementation; no fallback provider is selected.
   */
  agent(id: DriverId): AgentDriver { return this.read(this.agents, id) }

  /**
   * Enumerate declarations without invoking any native inventory or credential provider.
   * @returns Detached metadata and registration cleanup state; these are not native readiness claims.
   */
  list(): { metadata: DriverMetadata; disposing: boolean }[] {
    return [...this.models.values(), ...this.agents.values()].map(row => ({
      metadata: structuredClone(row.driver.metadata), disposing: row.closing,
    }))
  }

  private register<T extends ModelDriver | AgentDriver>(table: NamedEntries<Registration<T>>, driver: T, kind: 'model' | 'agent'): () => Promise<void> {
    if ((driver.metadata.apiVersion as number) !== 1 || driver.metadata.kind !== kind) throw new DriverError('Unsupported driver API version or role', 'INVALID_REQUEST')
    const row = { driver, closing: false }
    const remove = table.insert(driver.metadata.id, row)
    let cleanup: Promise<void> | undefined
    return () => cleanup ??= (async () => {
      row.closing = true
      await driver.dispose()
      remove()
    })()
  }

  private read<T>(table: NamedEntries<Registration<T>>, id: DriverId): T {
    const row = table.get(id)
    if (!row || row.closing) throw new DriverError('Driver is unavailable or disposing', 'UNAVAILABLE')
    return row.driver
  }
}

export default DriverRegistry
