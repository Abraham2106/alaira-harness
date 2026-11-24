import { type CampaignEvent, type CampaignEventType, type EventAttributeValue } from './catalog.ts';
export declare const CampaignEventSchema: import("../schema.ts").Schema<{
    schemaVersion: 1;
    eventId: string;
    at: string;
    type: CampaignEventType;
    campaignId: string;
    attributes: Record<string, EventAttributeValue>;
    candidateId?: string;
    evaluationId?: string;
    roundNumber?: number;
    journalSequence?: number;
}>;
export declare class EventLogError extends Error {
    readonly line: number;
    constructor(line: number, message: string);
}
/** Parse and validate a JSONL event log: schema, no forbidden attribute, unique ids, increasing journal sequence. */
export declare function parseEventLog(text: string): readonly CampaignEvent[];
export interface CandidateTrace {
    readonly candidateId: string;
    readonly preflight: boolean | null;
    readonly evaluated: boolean;
    readonly decision: string | null;
    readonly reasonCodes: readonly string[];
}
export interface RoundTrace {
    readonly roundNumber: number;
    readonly baselineEvaluated: boolean;
    readonly evidenceMined: boolean;
    readonly proposed: boolean;
    readonly candidates: readonly CandidateTrace[];
    readonly merged: boolean;
    readonly promotion: {
        readonly prepared: boolean;
        readonly committed: boolean;
    };
    readonly kept: boolean;
    readonly outcome: string | null;
    /** Departures from the §5.1 order; empty for a well-formed round. */
    readonly problems: readonly string[];
}
/** Rebuild every round from the events of one campaign. */
export declare function reconstructRounds(events: readonly CampaignEvent[]): readonly RoundTrace[];
