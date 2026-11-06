import { addAbortListener } from 'node:events'
import type SubagentRuntime from '@deepseek-ai/dsh-subagent'
import type { ResolvedSubagentStartRequest, SubagentCapabilities, SubagentProvider } from '@deepseek-ai/dsh-subagent'
import { DriverError } from './error.ts'
import type { AgentDriver, AgentDriverRun, DriverMetadata } from './types.ts'

/** Managed one-shot agent route; the upstream runtime retains parent, capability and process authority. */
export class RoutedAgentDriver implements AgentDriver {
  readonly name: string
  readonly capabilities: SubagentCapabilities
  readonly inheritsParentContext: boolean
  private readonly provider: SubagentProvider
  private readonly active = new Map<AbortController, { pending: Promise<AgentDriverRun>; owned: boolean }>()
  private closing: Promise<void> | undefined

  /**
   * @param metadata Versioned host declaration; no native readiness or confinement claim is inferred.
   * @param runtime Existing managed subagent runtime; raw provider.start is never called here.
   * @param name Exact registered one-shot backend, captured by identity.
   * @param authorize Mandatory trusted-host admission, including any required native confinement/version checks.
   */
  constructor(
    readonly metadata: DriverMetadata<'agent'>,
    private readonly runtime: Pick<SubagentRuntime, 'getProvider' | 'startActivation'>,
    name: string,
    private readonly authorize: (request: ResolvedSubagentStartRequest) => Promise<void>,
  ) {
    const provider = runtime.getProvider(name)
    if (!provider?.start || provider.prepareContinuable) throw new DriverError('One-shot agent provider is unavailable', 'UNAVAILABLE')
    if ((metadata.apiVersion as number) !== 1 || (metadata.kind as string) !== 'agent') throw new DriverError('Invalid agent driver declaration', 'INVALID_REQUEST')
    this.provider = provider
    this.name = name
    this.capabilities = Object.freeze({ ...provider.capabilities })
    this.inheritsParentContext = provider.inheritsParentContext
  }

  /** Authorize and start through the managed runtime; publication racing cancellation is cleaned before rejection.
   * @param request Exact live parent, cwd, requested capabilities and caller signal.
   * @returns An owned upstream run; result completion alone never certifies resource release.
   */
  start(request: ResolvedSubagentStartRequest): Promise<AgentDriverRun> {
    if (this.closing) return Promise.reject(new DriverError('Agent driver is closed', 'UNAVAILABLE'))
    const controller = new AbortController(), signal = AbortSignal.any([request.signal, controller.signal])
    const pending = Promise.resolve().then(async (): Promise<AgentDriverRun> => {
      this.assertRoute(signal)
      await this.authorize({ ...request, signal })
      this.assertRoute(signal)
      const { signal: _signal, label, ...input } = request
      // The upstream operation validates exact live parent, capabilities, schema and depth before dispatch.
      const activation = await this.runtime.startActivation({
        provider: this.name, label: label ?? this.name, request: input, signal, delivery: 'caller',
      })
      operation.owned = true
      let cleanup: Promise<void> | undefined
      const dispose = (): Promise<void> => cleanup ??= Promise.resolve().then(async () => {
        listener[Symbol.dispose]()
        controller.abort()
        await activation.dispose()
        this.active.delete(controller)
      })
      const listener = addAbortListener(signal, () => { void dispose().catch(() => {}) })
      if (signal.aborted || this.closing) {
        await dispose()
        throw signal.aborted ? DriverError.fromSignal(signal) : new DriverError('Agent driver is closed', 'UNAVAILABLE')
      }
      return {
        id: activation.childId,
        result: activation.result.then((result) => {
          if (!signal.aborted) return result
          const failure = DriverError.fromSignal(signal)
          return { ...result, stopReason: 'aborted', failure: { code: failure.code, message: failure.message } }
        }),
        dispose,
      }
    })
    const operation = { pending, owned: false }
    this.active.set(controller, operation)
    // Before publication, cleanup remains the runtime's obligation. Published cleanup failures stay retained.
    void pending.catch(() => { if (!operation.owned) this.active.delete(controller) })
    return pending
  }

  /** Close admission, cancel in-flight starts/runs and await all published resource owners; failed cleanup stays failed. */
  dispose(): Promise<void> {
    return this.closing ??= Promise.resolve().then(async () => {
      const active = [...this.active]
      for (const [controller] of active) controller.abort()
      const results = await Promise.allSettled(active.map(async ([, operation]) => {
        let run: AgentDriverRun
        try { run = await operation.pending } catch (error) { if (operation.owned) throw error; return }
        await run.dispose()
      }))
      const errors = results.filter(row => row.status === 'rejected').map((row): unknown => row.reason)
      if (errors.length) throw new AggregateError(errors, 'Agent driver cleanup failed')
    })
  }

  private assertRoute(signal: AbortSignal): void {
    if (signal.aborted) throw DriverError.fromSignal(signal)
    if (this.closing || this.runtime.getProvider(this.name) !== this.provider) throw new DriverError('Agent provider changed or closed', 'UNAVAILABLE')
  }
}
