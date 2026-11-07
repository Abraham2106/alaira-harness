/** In-process native ownership with user priority and bounded aging; this is not a durable GPU lease. */
export type EnginePriority = 'user' | 'background'
interface Waiter { queued: number; priority: EnginePriority; identity?: AbortSignal; enter: () => void }

export class LocalEngineScheduler {
  private busy = false
  private readonly waiters: Waiter[] = []
  private readonly completions = new Set<Promise<undefined>>()
  // Same five-second preference used by the durable CPU queue; older background work eventually wins.
  private readonly userBonusMs = 5000

  /** Reserve ownership without interrupting the active native owner.
   * @param signal Cancellation while queued; after admission the native operation owns cancellation.
   * @param priority User actions precede recent background work; neither class can starve older work indefinitely.
   * @param identity Original preparation signal used only for queue promotion; defaults to the cancellation signal.
   * @returns Idempotent release after the owned native operation settles.
   */
  async acquire(signal?: AbortSignal, priority: EnginePriority = 'user', identity = signal): Promise<() => void> {
    signal?.throwIfAborted()
    if ((priority as string) !== 'user' && (priority as string) !== 'background') throw new Error('Invalid local scheduling priority')
    const admission = Promise.withResolvers<() => void>(), done = Promise.withResolvers<undefined>()
    this.completions.add(done.promise)
    let admitted = false, finished = false
    const finish = (): void => {
      finished = true; this.completions.delete(done.promise); done.resolve(undefined)
    }
    const release = (): void => {
      if (!admitted || finished) return
      finish(); this.busy = false; this.pump()
    }
    const cancel = (): void => {
      if (admitted || finished) return
      const index = this.waiters.indexOf(waiter)
      if (index >= 0) this.waiters.splice(index, 1)
      signal?.removeEventListener('abort', cancel)
      finish(); admission.reject(signal?.reason); this.pump()
    }
    const waiter: Waiter = {
      queued: performance.now(), priority, ...identity ? { identity } : {},
      enter: () => {
        if (signal?.aborted) { cancel(); return }
        admitted = true; this.busy = true
        signal?.removeEventListener('abort', cancel)
        admission.resolve(release)
      },
    }
    this.waiters.push(waiter)
    signal?.addEventListener('abort', cancel, { once: true })
    if (signal?.aborted) cancel()
    else this.pump()
    return admission.promise
  }

  /** Promote an already queued preparation when the user explicitly loads that same model.
   * @param signal Exact preparation signal; active native work is never interrupted or requeued.
   */
  promote(signal: AbortSignal): void {
    const waiter = this.waiters.find(row => row.identity === signal)
    if (waiter) waiter.priority = 'user'
  }

  /** Serialize a native control operation through the common queue.
   * @param action Native owner; release follows settlement, including failure.
   * @param priority Explicit user action or background preparation.
   * @returns Original operation result.
   */
  async control<T>(action: () => Promise<T>, priority: EnginePriority = 'user'): Promise<T> {
    const release = await this.acquire(undefined, priority)
    try { return await action() } finally { release() }
  }

  /** Hold ownership across streaming and consumer pacing.
   * @param action Native output generator, retaining its cancellation behavior.
   * @param signal Queued cancellation; the action owns cancellation once admitted.
   * @returns Unchanged stream output.
   */
  async *stream<T>(action: () => AsyncIterable<T>, signal?: AbortSignal): AsyncIterable<T> {
    const release = await this.acquire(signal)
    try { yield* action() } finally { release() }
  }

  /** Join operations reserved before this call; newly submitted work is outside this snapshot. */
  async drain(): Promise<void> { await Promise.all([...this.completions]) }

  private pump(): void {
    if (this.busy) return
    const score = (row: Waiter): number => row.queued - (row.priority === 'user' ? this.userBonusMs : 0)
    this.waiters.sort((left, right) => score(left) - score(right))
    this.waiters.shift()?.enter()
  }
}
