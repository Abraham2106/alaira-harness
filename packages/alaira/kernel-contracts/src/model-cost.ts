/** Token accounting for consumed model streams; missing usage never becomes latency or free work. */
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import type { ModelDriver } from './types.ts'

export interface ModelTokenCost {
  readonly unit: 'tokens'
  /** Sum of observed input and output tokens; a lower bound when complete is false. */
  readonly total: number
  readonly modelCalls: number
  /** Every consumed call ended successfully and supplied valid usage. Zero calls is complete. */
  readonly complete: boolean
}

/** Operation-owned meter. Does not own, cancel or dispose the borrowed driver. */
export class ModelTokenMeter {
  private total = 0
  private calls = 0
  private complete = true

  /** @returns Detached content-free cumulative observations, including failed calls. */
  snapshot(): ModelTokenCost {
    return Object.freeze({ unit: 'tokens', total: this.total, modelCalls: this.calls, complete: this.complete })
  }

  /**
   * Observe exactly the stream consumed by the caller, preserving backpressure and failures.
   * @param driver Borrowed model adapter.
   * @param request Exact dispatched request, including its owner's cancellation signal.
   * @returns Original chunks; the final usage event is authoritative for one call.
   */
  async *stream(driver: ModelDriver, request: GenerateOptions): AsyncGenerator<StreamChunk> {
    this.calls++
    let tokens: number | undefined
    let terminal = false
    let ended = false
    try {
      for await (const chunk of driver.stream(request)) {
        if (terminal) this.complete = false
        if (chunk.type === 'usage') {
          const { inputTokens, outputTokens, cacheReadTokens = 0, cacheWriteTokens = 0 } = chunk.usage
          const values = [inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens]
          const total = values.reduce((sum, value) => sum + value, 0)
          tokens = values.every(value => Number.isSafeInteger(value) && value >= 0)
            && Number.isSafeInteger(total) ? total : undefined
        }
        if (chunk.type === 'finish') terminal = ['stop', 'max-tokens', 'tool-calls'].includes(chunk.reason.kind)
        yield chunk
      }
      ended = true
    } finally {
      if (tokens !== undefined && Number.isSafeInteger(this.total + tokens)) this.total += tokens
      else this.complete = false
      if (!ended || !terminal) this.complete = false
    }
  }
}
