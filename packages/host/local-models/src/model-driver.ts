import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import { BlockAssembler, type LlmAdapter } from '@deepseek-ai/dsh-llm'
import { DriverError, type DriverAuditRecord, type DriverAuditSink, type DriverMetadata, type DriverModelIdentity, type DriverRunId, type ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'

/**
 * Publish an existing transport through the driver protocol without changing its requests or tool authority.
 * @param metadata Host-owned bridge identity; native version facts still require readback.
 * @param adapter Existing transport and discovery operations; none run during publication.
 * @param close Owner's asynchronous cancellation and native resource release.
 * @param audit Optional host ledger. A call without a session id is not recorded and still returns.
 * @param identityResolver Optional content-free native identity readback; it must not load a model.
 * @returns Driver with idempotent cleanup, including preservation of a failed cleanup promise.
 */
export function modelDriver(
  metadata: DriverMetadata<'model'>,
  adapter: Pick<LlmAdapter, 'stream' | 'listModels' | 'resolveModel'>,
  close: () => Promise<void>,
  audit?: DriverAuditSink,
  identityResolver?: (provider: string, model: string, signal?: AbortSignal) => Promise<DriverModelIdentity | undefined>,
): ModelDriver {
  let disposal: Promise<void> | undefined
  return {
    metadata,
    async *stream(request) {
      const started = performance.now(), assembler = new BlockAssembler()
      let phase: DriverAuditRecord['phase'] = 'completed'
      try {
        for await (const chunk of adapter.stream(request)) {
          assembler.push(chunk)
          yield chunk
        }
      } catch (error) {
        phase = request.signal?.aborted ? 'cancelled' : 'failed'
        if (request.signal?.aborted) throw DriverError.fromSignal(request.signal)
        throw error
      } finally {
        if (audit && request.sessionId) {
          const latencyMs = Math.max(0, Math.round(performance.now() - started))
          const usage = assembler.usage
          const record: DriverAuditRecord = {
            runId: brandString<DriverRunId>(randomUUID()),
            sessionId: request.sessionId,
            driverId: metadata.id,
            origin: 'local',
            phase,
            at: new Date().toISOString(),
            native: { engine: metadata.implementation.name, version: metadata.implementation.version },
            ...(usage
              ? { usage: { inputTokens: Math.max(0, usage.inputTokens), outputTokens: Math.max(0, usage.outputTokens), latencyMs } }
              : {}),
          }
          await audit.append(record)
        }
      }
    },
    listModels: provider => adapter.listModels(provider),
    async resolveModel(provider, model, signal) {
      if (signal?.aborted) throw DriverError.fromSignal(signal)
      const resolved = await adapter.resolveModel(provider, model, signal)
      if (signal?.aborted) throw DriverError.fromSignal(signal)
      return resolved
    },
    ...(identityResolver ? {
      async resolveNativeModelIdentity(provider: string, model: string, signal?: AbortSignal) {
        if (signal?.aborted) throw DriverError.fromSignal(signal)
        const identity = await identityResolver(provider, model, signal)
        if (signal?.aborted) throw DriverError.fromSignal(signal)
        return identity
      },
    } : {}),
    dispose: () => disposal ??= Promise.resolve().then(close),
  }
}
