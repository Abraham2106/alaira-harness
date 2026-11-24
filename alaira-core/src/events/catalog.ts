/**
 * Campaign events (ADR-D6): the shape, the catalog of types and the rules that keep reserved content out.
 * Pure: no I/O and no clock; callers pass time and identifiers in.
 */
import type { JournalStepName, JournalStepRecord } from '../stores/journal-store.ts'

export const CAMPAIGN_EVENT_SCHEMA_VERSION = 1

export type CampaignEventType =
  | 'campaign.started' | 'campaign.stopped' | 'campaign.failed'
  | 'round.started' | 'round.finished'
  | 'evaluation.started' | 'evaluation.finished' | 'evaluation.interrupted'
  | 'evidence.mined'
  | 'proposal.started' | 'proposal.finished'
  | 'preflight.finished'
  | 'gate.decided'
  | 'merge.started' | 'merge.finished'
  | 'promotion.prepared' | 'promotion.committed'
  | 'profile.kept'
  | 'cost.observed'
  | 'baseline.started' | 'baseline.finished' | 'baseline.interrupted'

export type EventAttributeValue = string | number | boolean | null

export interface CampaignEvent {
  readonly schemaVersion: typeof CAMPAIGN_EVENT_SCHEMA_VERSION
  readonly eventId: string
  readonly at: string
  readonly type: CampaignEventType
  readonly campaignId: string
  readonly roundNumber?: number
  readonly candidateId?: string
  readonly evaluationId?: string
  /** Journal sequence the event was derived from, linking the event to durable state. */
  readonly journalSequence?: number
  readonly attributes: Readonly<Record<string, EventAttributeValue>>
}

/**
 * Keys never written to an event at any depth: prompts, transcripts, task bodies, tool output and anything naming the
 * reserved partitions' contents. Matches the experiment ledger's list, plus raw failure traces.
 */
export const FORBIDDEN_EVENT_KEYS: ReadonlySet<string> = new Set([
  'prompt', 'prompts', 'messages', 'transcript', 'heldOutTrace', 'heldOutTraces', 'sealedTrace', 'sealedTraces',
  'dho', 'dsl', 'Dho', 'Dsl', 'taskText', 'toolOutput', 'instructions', 'fixtures', 'failureTraces', 'snippet',
  'snippets', 'stdout', 'stderr', 'content', 'text', 'detail', 'message', 'error', 'stack',
])

const REASON_CODE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/
const MAX_DEPTH = 4
const MAX_ATTRIBUTES = 64
const MAX_STRING = 256

/**
 * Flatten a payload into dotted primitive attributes, dropping forbidden keys at any depth, long strings and anything
 * beyond fixed depth and count limits. Arrays of primitives become comma-joined strings; other arrays become counts.
 */
export function eventAttributes(payload: Record<string, unknown>): Record<string, EventAttributeValue> {
  const out: Record<string, EventAttributeValue> = {}
  let count = 0
  const put = (key: string, value: EventAttributeValue) => {
    if (count >= MAX_ATTRIBUTES) return
    out[key] = value
    count++
  }
  const visit = (prefix: string, value: unknown, depth: number) => {
    if (value === null || typeof value === 'boolean') return put(prefix, value)
    if (typeof value === 'number') return put(prefix, Number.isFinite(value) ? value : null)
    if (typeof value === 'string') return put(prefix, value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value)
    if (Array.isArray(value)) {
      if (value.every(item => item === null || ['string', 'number', 'boolean'].includes(typeof item))) {
        const joined = value.map(item => String(item)).join(',')
        return put(prefix, joined.length > MAX_STRING ? `${joined.slice(0, MAX_STRING)}…` : joined)
      }
      return put(`${prefix}.count`, value.length)
    }
    if (typeof value !== 'object' || depth >= MAX_DEPTH) return
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_EVENT_KEYS.has(key)) continue
      // `reason` carries stop codes (`max_rounds`, `tau_par`) but also free error text; keep only code-like values.
      if (key === 'reason' && !(typeof nested === 'string' && REASON_CODE.test(nested))) continue
      visit(prefix ? `${prefix}.${key}` : key, nested, depth + 1)
    }
  }
  visit('', payload, 0)
  return out
}

/** Event type for each journal step; every step maps to exactly one type. */
export const JOURNAL_STEP_EVENTS: Readonly<Record<JournalStepName, CampaignEventType>> = Object.freeze({
  round_start: 'round.started',
  evaluate: 'evaluation.finished',
  evidence: 'evidence.mined',
  propose: 'proposal.started',
  candidate_preflight: 'preflight.finished',
  candidate_evaluate: 'evaluation.finished',
  candidate_gate: 'gate.decided',
  merge_build: 'merge.started',
  merge_evaluate: 'evaluation.finished',
  merge_revalidate: 'merge.finished',
  promotion_intent: 'promotion.prepared',
  promote: 'promotion.committed',
  keep_profile: 'profile.kept',
  round_complete: 'round.finished',
  campaign_stop: 'campaign.stopped',
  cost_start: 'evaluation.started',
  cost_observation: 'cost.observed',
  evaluation_interrupted: 'evaluation.interrupted',
  baseline_start: 'baseline.started',
  baseline_complete: 'baseline.finished',
  baseline_interrupted: 'baseline.interrupted',
})

/** Derive the event for one journal record. */
export function eventFromJournalStep(record: JournalStepRecord, eventId: string): CampaignEvent {
  const payload = record.payload
  const candidateId = typeof payload.candidateId === 'string' ? payload.candidateId : undefined
  const evaluationId = typeof payload.evaluationId === 'string' ? payload.evaluationId : undefined
  return Object.freeze({
    schemaVersion: CAMPAIGN_EVENT_SCHEMA_VERSION,
    eventId,
    at: record.at,
    type: JOURNAL_STEP_EVENTS[record.step],
    campaignId: record.campaignId,
    roundNumber: record.roundNumber,
    ...(candidateId === undefined ? {} : { candidateId }),
    ...(evaluationId === undefined ? {} : { evaluationId }),
    journalSequence: record.sequence,
    attributes: Object.freeze({ step: record.step, ...eventAttributes(payload) }),
  })
}

/** Build an event that has no journal step behind it (campaign start and failure). */
export function campaignEvent(
  type: CampaignEventType, campaignId: string, eventId: string, at: string, attributes: Record<string, unknown>,
): CampaignEvent {
  return Object.freeze({
    schemaVersion: CAMPAIGN_EVENT_SCHEMA_VERSION, eventId, at, type, campaignId,
    attributes: Object.freeze(eventAttributes(attributes)),
  })
}

/** True when no forbidden key appears anywhere in a serialized event. Used by sinks as a last check. */
export function isPublishable(event: CampaignEvent): boolean {
  for (const key of Object.keys(event.attributes)) {
    if (key.split('.').some(part => FORBIDDEN_EVENT_KEYS.has(part))) return false
  }
  return true
}
