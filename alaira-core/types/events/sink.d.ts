/** Where campaign events go (ADR-D6). A sink never changes the outcome of a campaign. */
import type { CampaignEvent } from './catalog.ts';
export interface CampaignEventSink {
    /** Must not throw and must not block; implementations queue internally. */
    publish(event: CampaignEvent): void;
    /** Resolve when queued events are durable or delivered. Never rejects. */
    flush(): Promise<void>;
}
/** A sink that drops everything; the default when observability is off. */
export declare const NULL_EVENT_SINK: CampaignEventSink;
/**
 * Protect a campaign from its sinks: the first failure is reported once through `onFailure` and the sink is then
 * disabled. Several sinks can be combined; one failing does not affect the others.
 */
export declare function guardedSink(sinks: readonly CampaignEventSink[], onFailure?: (error: unknown) => void): CampaignEventSink;
/** Collects events in memory; for tests and for building reports inside one process. */
export declare class MemoryEventSink implements CampaignEventSink {
    readonly events: CampaignEvent[];
    publish(event: CampaignEvent): void;
    flush(): Promise<void>;
}
