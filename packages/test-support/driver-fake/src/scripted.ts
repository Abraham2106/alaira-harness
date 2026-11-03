/** Synthetic scripts only: no processes, filesystem, network or model runtime. */
import { randomUUID } from 'node:crypto'
import type { GenerateOptions, StreamChunk, ContentBlock, LlmModelInfo, LlmResolvedModelInfo } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { ResolvedSubagentStartRequest, SubagentCapabilities } from '@deepseek-ai/dsh-subagent'
import { DriverError } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { AgentDriver, AgentDriverRun, AgentDriverResult, DriverId, DriverMetadata, ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'

/** Each invocation consumes exactly one bounded, synthetic script step. */
export interface ScriptStep<T> { readonly output?: readonly T[]; readonly end: 'success' | 'error' | 'abort' }

/** Observable fixture counters, unrelated to real native engine inventory. */
export interface FixtureResources {
  /** Currently active synthetic operations. */
  active: number
  /** Registered cancellation listeners. */
  listeners: number
  /** Script steps not yet consumed. */
  remaining: number
  /** Driver-wide disposal executions, excluding per-run cleanup. */
  disposals: number
}

class ScriptRunner<T> {
  private readonly steps: ScriptStep<T>[]
  private readonly active = new Map<AsyncGenerator<T>, AbortController>()
  private closing: Promise<void> | undefined
  listeners = 0
  disposeCalls = 0
  constructor(steps: readonly ScriptStep<T>[]) {
    if (steps.length > 64 || steps.some(step => (step.output?.length ?? 0) > 256)) throw new Error('Synthetic script exceeds fixture bounds')
    this.steps = [...steps]
  }
  get activeCount(): number { return this.active.size }
  get remaining(): number { return this.steps.length }
  assertOpen(): void { if (this.closing) throw new DriverError('Synthetic driver is disposed', 'UNAVAILABLE') }

  operation(upstream?: AbortSignal) {
    const controller = new AbortController()
    const signal = upstream ? AbortSignal.any([upstream, controller.signal]) : controller.signal
    async function* generate(this: ScriptRunner<T>): AsyncGenerator<T> {
      this.assertOpen()
      if (signal.aborted) throw DriverError.fromSignal(signal)
      const step = this.steps.shift()
      if (!step) throw new DriverError('Synthetic script exhausted', 'INVALID_REQUEST')
      this.active.set(stream, controller)
      try {
        for (const value of step.output ?? []) {
          if (signal.aborted) throw DriverError.fromSignal(signal)
          yield value
        }
        if (signal.aborted) throw DriverError.fromSignal(signal)
        if (step.end === 'error') throw new DriverError('Synthetic provider failure', 'PROVIDER_ERROR')
        if (step.end === 'abort') {
          const abort = () => rejectAbort(DriverError.fromSignal(signal))
          let rejectAbort: (error: DriverError) => void
          this.listeners++
          try {
            await new Promise<never>((_accept, reject) => {
              rejectAbort = reject
              signal.addEventListener('abort', abort, { once: true })
              if (signal.aborted) abort()
            })
          } finally { signal.removeEventListener('abort', abort); this.listeners-- }
        }
      } finally { this.active.delete(stream) }
    }
    const stream = generate.call(this)
    let disposal: Promise<void> | undefined
    return { stream, dispose: () => disposal ??= (async () => {
      controller.abort()
      await stream.return(undefined)
    })() }
  }

  dispose(): Promise<void> {
    return this.closing ??= (async () => {
      this.disposeCalls++
      for (const controller of this.active.values()) controller.abort()
      await Promise.all([...this.active.keys()].map(stream => stream.return(undefined)))
    })()
  }
}

/** Model fixture exposes resource counts so tests can reject incomplete cleanup. */
export class ScriptedModelDriver implements ModelDriver {
  readonly metadata: DriverMetadata<'model'>
  private readonly runner: ScriptRunner<StreamChunk>
  constructor(id: DriverId, steps: readonly ScriptStep<StreamChunk>[]) {
    this.metadata = { apiVersion: 1, id, kind: 'model', implementation: { name: 'synthetic-fixture', version: '1' }, tools: 'declarative' } as const
    this.runner = new ScriptRunner(steps)
  }
  /** Observable fixture ownership; no native resource claims are implied.
   * @returns Active operations, listeners, script remainder and disposal count.
   */
  get resources(): FixtureResources {
    return { active: this.runner.activeCount, listeners: this.runner.listeners,
      remaining: this.runner.remaining, disposals: this.runner.disposeCalls }
  }
  async listModels(provider: string): Promise<LlmModelInfo[]> {
    this.runner.assertOpen()
    return provider === this.metadata.id ? [{ provider, id: 'scripted', name: 'Synthetic model' }] : []
  }
  async resolveModel(provider: string, model: string, signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
    this.runner.assertOpen()
    if (signal?.aborted) throw DriverError.fromSignal(signal)
    if (provider !== this.metadata.id || model !== 'scripted') throw new DriverError('Unknown synthetic model', 'INVALID_REQUEST')
    return { provider, id: model, name: 'Synthetic model' }
  }
  stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    if (options.provider !== this.metadata.id || options.model !== 'scripted') throw new DriverError('Unexpected synthetic request', 'INVALID_REQUEST')
    return this.runner.operation(options.signal).stream
  }
  dispose(): Promise<void> { return this.runner.dispose() }
}

/** Agent fixture retains upstream result/disposal behavior, with typed deadline and cancellation failures. */
export class ScriptedAgentDriver implements AgentDriver {
  readonly metadata: DriverMetadata<'agent'>
  readonly capabilities: SubagentCapabilities = { agentOptions: false, agentPreset: false, outputSchema: false, depthLimit: false }
  readonly inheritsParentContext: boolean = false
  private readonly runner: ScriptRunner<ContentBlock>
  constructor(readonly name: DriverId, steps: readonly ScriptStep<ContentBlock>[]) {
    this.metadata = { apiVersion: 1, id: name, kind: 'agent', implementation: { name: 'synthetic-fixture', version: '1' }, tools: 'none' } as const
    this.runner = new ScriptRunner(steps)
  }
  /** Observable fixture ownership; independent of native backend state.
   * @returns Active operations, listeners, script remainder and disposal count.
   */
  get resources(): FixtureResources {
    return { active: this.runner.activeCount, listeners: this.runner.listeners,
      remaining: this.runner.remaining, disposals: this.runner.disposeCalls }
  }
  async start(request: ResolvedSubagentStartRequest): Promise<AgentDriverRun> {
    this.runner.assertOpen()
    if (request.agentOptions !== undefined || request.agentPreset !== undefined
      || request.outputSchema !== undefined || request.maxDepth !== undefined) {
      throw new DriverError('Unsupported synthetic agent capability', 'INVALID_REQUEST')
    }
    if (request.signal.aborted) throw DriverError.fromSignal(request.signal)
    const operation = this.runner.operation(request.signal)
    const result = (async (): Promise<AgentDriverResult> => {
      const output: ContentBlock[] = []
      try {
        for await (const block of operation.stream) output.push(block)
        return { stopReason: 'completed', output }
      } catch (error) {
        if (!(error instanceof DriverError)) throw error
        return {
          stopReason: error.code === 'ABORTED' || error.code === 'TIMEOUT' ? 'aborted' : 'error',
          output, diagnostic: error.message, failure: error.failure,
        }
      }
    })()
    return { id: SessionId(randomUUID()), result, dispose: operation.dispose }
  }
  dispose(): Promise<void> { return this.runner.dispose() }
}
