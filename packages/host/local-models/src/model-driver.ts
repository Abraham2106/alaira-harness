import type { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { DriverMetadata, ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { DriverError } from '@deepseek-ai/dsh-alaira-kernel-contracts'

/**
 * Publish an existing transport through the driver protocol without changing its requests or tool authority.
 * @param metadata Host-owned bridge identity; native version facts still require readback.
 * @param adapter Existing transport and discovery operations; none run during publication.
 * @param close Owner's asynchronous cancellation and native resource release.
 * @returns Driver with idempotent cleanup, including preservation of a failed cleanup promise.
 */
export function modelDriver(
  metadata: DriverMetadata<'model'>,
  adapter: Pick<LlmAdapter, 'stream' | 'listModels' | 'resolveModel'>,
  close: () => Promise<void>,
): ModelDriver {
  let disposal: Promise<void> | undefined
  return {
    metadata,
    async *stream(request) {
      try { yield* adapter.stream(request) }
      catch (error) {
        if (request.signal?.aborted) throw DriverError.fromSignal(request.signal)
        throw error
      }
    },
    listModels: provider => adapter.listModels(provider),
    async resolveModel(provider, model, signal) {
      if (signal?.aborted) throw DriverError.fromSignal(signal)
      const resolved = await adapter.resolveModel(provider, model, signal)
      if (signal?.aborted) throw DriverError.fromSignal(signal)
      return resolved
    },
    dispose: () => disposal ??= Promise.resolve().then(close),
  }
}
