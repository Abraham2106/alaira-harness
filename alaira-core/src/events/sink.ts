/** Where campaign events go (ADR-D6). A sink never changes the outcome of a campaign. */
import type { CampaignEvent } from './catalog.ts'

export interface CampaignEventSink {
  /** Must not throw and must not block; implementations queue internally. */
  publish(event: CampaignEvent): void
  /** Resolve when queued events are durable or delivered. Never rejects. */
  flush(): Promise<void>
}

/** A sink that drops everything; the default when observability is off. */
export const NULL_EVENT_SINK: CampaignEventSink = Object.freeze({
  publish() {},
  async flush() {},
})

/**
 * Protect a campaign from its sinks: the first failure is reported once through `onFailure` and the sink is then
 * disabled. Several sinks can be combined; one failing does not affect the others.
 */
export function guardedSink(sinks: readonly CampaignEventSink[], onFailure: (error: unknown) => void = () => {}): CampaignEventSink {
  const live = new Set(sinks)
  const fail = (sink: CampaignEventSink, error: unknown) => {
    if (!live.delete(sink)) return
    try { onFailure(error) } catch (_reporterError) { /* a failing reporter must not reach the campaign either */ }
  }
  return {
    publish(event) {
      for (const sink of [...live]) {
        try { sink.publish(event) } catch (error) { fail(sink, error) }
      }
    },
    async flush() {
      await Promise.all([...live].map(async (sink) => {
        try { await sink.flush() } catch (error) { fail(sink, error) }
      }))
    },
  }
}

/** Collects events in memory; for tests and for building reports inside one process. */
export class MemoryEventSink implements CampaignEventSink {
  readonly events: CampaignEvent[] = []
  publish(event: CampaignEvent): void { this.events.push(event) }
  async flush(): Promise<void> {}
}
