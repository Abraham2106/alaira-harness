/** Shared FIFO ownership for native model memory, independent of engine transports. */
export class LocalEngineScheduler {
  private tail: Promise<void> = Promise.resolve()

  /**
   * Reserve the next turn; a cancelled waiter never releases an earlier owner's turn.
   * @param signal Operation cancellation; it does not terminate the current native owner.
   * @returns Idempotent release, called only after the owned native operation settles.
   */
  async acquire(signal?: AbortSignal): Promise<() => void> {
    signal?.throwIfAborted()
    const previous = this.tail
    let release!: () => void
    const slot = new Promise<void>((resolve) => { release = resolve })
    this.tail = previous.then(() => slot)
    let abort: (() => void) | undefined
    try {
      if (signal) {
        const cancelled = new Promise<never>((_resolve, reject) => {
          abort = () => reject(signal.reason)
          signal.addEventListener('abort', abort, { once: true })
          if (signal.aborted) abort()
        })
        await Promise.race([previous, cancelled])
        signal.throwIfAborted()
      } else await previous
      return release
    } catch (error) {
      release()
      throw error
    } finally {
      if (signal && abort) signal.removeEventListener('abort', abort)
    }
  }

  /**
   * Serialize a native control operation with every admitted stream.
   * @param action Operation retaining ownership until native completion, including on failure.
   * @returns Original operation result.
   */
  async control<T>(action: () => Promise<T>): Promise<T> {
    const release = await this.acquire()
    try { return await action() } finally { release() }
  }

  /**
   * Retain native ownership until a stream completes, fails or its consumer closes it.
   * @param action Existing engine stream, including its admission check and cancellation.
   * @param signal Cancellation while waiting; the action owns cancellation after admission.
   * @returns Original engine output without protocol conversion.
   */
  async *stream<T>(action: () => AsyncIterable<T>, signal?: AbortSignal): AsyncIterable<T> {
    const release = await this.acquire(signal)
    try { yield* action() } finally { release() }
  }

  /** Wait for already reserved operations; their owners remain responsible for cancellation. */
  async drain(): Promise<void> { await this.tail }
}
