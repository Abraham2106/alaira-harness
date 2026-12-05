/** Test-only host receiver for a pinned, keyless SDK model adapter. */
export const modelFixtureMethod = 'alaira/keylessFixtureModel'
const denied = () => new Error('keyless model fixture unavailable')

export interface ModelFixtureLease {
  readonly arm: (signal: AbortSignal) => void
  readonly revoke: () => void
  readonly receive: (method: string, params: unknown) => Promise<{ readonly text: string }>
  readonly dispatches: () => number
}

export function modelFixtureLease(deliver: (signal: AbortSignal) => Promise<string>): ModelFixtureLease {
  const lifetime = new AbortController()
  let owner: AbortSignal | undefined
  let dispatched = 0
  const revoke = () => {
    owner?.removeEventListener('abort', revoke)
    lifetime.abort()
  }
  return Object.freeze({
    arm(signal: AbortSignal) {
      if (owner || signal.aborted || lifetime.signal.aborted) throw denied()
      owner = signal
      signal.addEventListener('abort', revoke, { once: true })
    },
    revoke,
    dispatches: () => dispatched,
    async receive(method: string, params: unknown) {
      if (method !== modelFixtureMethod || params === null || typeof params !== 'object'
        || Array.isArray(params) || Object.keys(params).length !== 1
        || !Object.hasOwn(params, 'ordinal') || (params as { ordinal: unknown }).ordinal !== 1
        || !owner || lifetime.signal.aborted || dispatched !== 0) throw denied()
      dispatched = 1 // Debit before the call, even when it throws or the owner revokes it.
      try {
        const text = await deliver(lifetime.signal)
        if (lifetime.signal.aborted || typeof text !== 'string' || Buffer.byteLength(text) > 256) throw denied()
        return { text }
      } catch {
        throw denied()
      }
    },
  })
}
