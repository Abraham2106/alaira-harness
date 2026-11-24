/**
 * Campaign events (ADR-D6): the shape, the catalog of types and the rules that keep reserved content out.
 * Pure: no I/O and no clock; callers pass time and identifiers in.
 */
import type { JournalStepName, JournalStepRecord } from '../stores/journal-store.ts';
export declare const CAMPAIGN_EVENT_SCHEMA_VERSION = 1;
export type CampaignEventType = 'campaign.started' | 'campaign.stopped' | 'campaign.failed' | 'round.started' | 'round.finished' | 'evaluation.started' | 'evaluation.finished' | 'evaluation.interrupted' | 'evidence.mined' | 'proposal.started' | 'proposal.finished' | 'preflight.finished' | 'gate.decided' | 'merge.started' | 'merge.finished' | 'promotion.prepared' | 'promotion.committed' | 'profile.kept' | 'cost.observed' | 'baseline.started' | 'baseline.finished' | 'baseline.interrupted';
export type EventAttributeValue = string | number | boolean | null;
export interface CampaignEvent {
    readonly schemaVersion: typeof CAMPAIGN_EVENT_SCHEMA_VERSION;
    readonly eventId: string;
    readonly at: string;
    readonly type: CampaignEventType;
    readonly campaignId: string;
    readonly roundNumber?: number;
    readonly candidateId?: string;
    readonly evaluationId?: string;
    /** Journal sequence the event was derived from, linking the event to durable state. */
    readonly journalSequence?: number;
    readonly attributes: Readonly<Record<string, EventAttributeValue>>;
}
/**
 * Keys never written to an event at any depth: prompts, transcripts, task bodies, tool output and anything naming the
 * reserved partitions' contents. Matches the experiment ledger's list, plus raw failure traces.
 */
export declare const FORBIDDEN_EVENT_KEYS: ReadonlySet<string>;
/**
 * Flatten a payload into dotted primitive attributes, dropping forbidden keys at any depth, long strings and anything
 * beyond fixed depth and count limits. Arrays of primitives become comma-joined strings; other arrays become counts.
 */
export declare function eventAttributes(payload: Record<string, unknown>): Record<string, EventAttributeValue>;
/** Event type for each journal step; every step maps to exactly one type. */
export declare const JOURNAL_STEP_EVENTS: Readonly<Record<JournalStepName, CampaignEventType>>;
/** Derive the event for one journal record. */
export declare function eventFromJournalStep(record: JournalStepRecord, eventId: string): CampaignEvent;
/** Build an event that has no journal step behind it (campaign start and failure). */
export declare function campaignEvent(type: CampaignEventType, campaignId: string, eventId: string, at: string, attributes: Record<string, unknown>): CampaignEvent;
/** True when no forbidden key appears anywhere in a serialized event. Used by sinks as a last check. */
export declare function isPublishable(event: CampaignEvent): boolean;
