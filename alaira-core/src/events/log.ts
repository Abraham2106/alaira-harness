/**
 * Reading an event log back (ADR-D6): strict schema validation of each JSONL line, and reconstruction of every round
 * as the sequence of docs/proyecto/02 §5.1 — baseline evaluation, evidence, K candidates (preflight, evaluation, gate),
 * then promotion or keep. Pure; callers read the file.
 */
import { s } from '../schema.ts'
import { CAMPAIGN_EVENT_SCHEMA_VERSION, isPublishable, JOURNAL_STEP_EVENTS, type CampaignEvent, type CampaignEventType, type EventAttributeValue } from './catalog.ts'

const EVENT_TYPES = [...new Set<CampaignEventType>([
  'campaign.started', 'campaign.stopped', 'campaign.failed', ...Object.values(JOURNAL_STEP_EVENTS),
])] as [CampaignEventType, ...CampaignEventType[]]

const primitive = (value: unknown): value is EventAttributeValue =>
  value === null || ['string', 'boolean'].includes(typeof value) || (typeof value === 'number' && Number.isFinite(value))

export const CampaignEventSchema = s.strictObject({
  schemaVersion: s.literal(CAMPAIGN_EVENT_SCHEMA_VERSION),
  eventId: s.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/),
  at: s.isoDateTime(),
  type: s.enum(EVENT_TYPES),
  campaignId: s.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/),
  roundNumber: s.number().int().positive().optional(),
  candidateId: s.string().regex(/^.{1,200}$/).optional(),
  evaluationId: s.string().regex(/^.{1,200}$/).optional(),
  journalSequence: s.number().int().positive().optional(),
  attributes: s.custom((value): value is Record<string, EventAttributeValue> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).length <= 65 && Object.values(value).every(primitive)),
})

export class EventLogError extends Error {
  constructor(readonly line: number, message: string) {
    super(`event-log line ${line}: ${message}`)
    this.name = 'EventLogError'
  }
}

/** Parse and validate a JSONL event log: schema, no forbidden attribute, unique ids, increasing journal sequence. */
export function parseEventLog(text: string): readonly CampaignEvent[] {
  const events: CampaignEvent[] = []
  const ids = new Set<string>()
  let lastSequence = 0
  for (const [index, line] of text.split('\n').entries()) {
    if (line.trim() === '') continue
    let raw: unknown
    try { raw = JSON.parse(line) } catch { throw new EventLogError(index + 1, 'not JSON') }
    const parsed = CampaignEventSchema.safeParse(raw)
    if (!parsed.success) throw new EventLogError(index + 1, parsed.error.message)
    const event = parsed.data as CampaignEvent
    if (!isPublishable(event)) throw new EventLogError(index + 1, 'forbidden attribute')
    if (ids.has(event.eventId)) throw new EventLogError(index + 1, 'duplicate eventId')
    ids.add(event.eventId)
    if (event.journalSequence !== undefined) {
      if (event.journalSequence <= lastSequence) throw new EventLogError(index + 1, 'journal sequence out of order')
      lastSequence = event.journalSequence
    }
    events.push(event)
  }
  return events
}

export interface CandidateTrace {
  readonly candidateId: string
  readonly preflight: boolean | null
  readonly evaluated: boolean
  readonly decision: string | null
  readonly reasonCodes: readonly string[]
}

export interface RoundTrace {
  readonly roundNumber: number
  readonly baselineEvaluated: boolean
  readonly evidenceMined: boolean
  readonly proposed: boolean
  readonly candidates: readonly CandidateTrace[]
  readonly merged: boolean
  readonly promotion: { readonly prepared: boolean, readonly committed: boolean }
  readonly kept: boolean
  readonly outcome: string | null
  /** Departures from the §5.1 order; empty for a well-formed round. */
  readonly problems: readonly string[]
}

/** Rebuild every round from the events of one campaign. */
export function reconstructRounds(events: readonly CampaignEvent[]): readonly RoundTrace[] {
  const byRound = new Map<number, CampaignEvent[]>()
  for (const event of events) {
    if (event.roundNumber === undefined || event.type === 'campaign.stopped') continue
    byRound.set(event.roundNumber, [...byRound.get(event.roundNumber) ?? [], event])
  }
  return [...byRound.entries()].sort(([a], [b]) => a - b).map(([roundNumber, rows]) => {
    const problems: string[] = []
    const step = (event: CampaignEvent) => String(event.attributes.step ?? '')
    const index = (predicate: (event: CampaignEvent) => boolean) => rows.findIndex(predicate)
    const start = index(event => event.type === 'round.started')
    const baseline = index(event => step(event) === 'evaluate')
    const evidence = index(event => event.type === 'evidence.mined')
    const propose = index(event => event.type === 'proposal.started')
    const finish = index(event => event.type === 'round.finished')
    if (start !== 0) problems.push('round does not begin with round.started')
    if (baseline < 0) problems.push('no baseline evaluation')
    if (evidence >= 0 && evidence < baseline) problems.push('evidence before baseline evaluation')
    if (propose >= 0 && propose < evidence) problems.push('proposal before evidence')

    const candidateIds = [...new Set(rows.map(event => event.candidateId).filter((id): id is string => id !== undefined && /-c\d+$/.test(id)))]
    const candidates = candidateIds.map((candidateId): CandidateTrace => {
      const mine = rows.filter(event => event.candidateId === candidateId)
      const gates = mine.filter(event => event.type === 'gate.decided')
      const gate = gates.at(-1)
      const preflightEvent = mine.find(event => event.type === 'preflight.finished')
      const evaluatedAt = rows.findIndex(event => event.candidateId === candidateId && step(event) === 'candidate_evaluate')
      const gateAt = gate === undefined ? -1 : rows.indexOf(gate)
      if (gate === undefined) problems.push(`${candidateId}: no gate decision`)
      if (propose >= 0 && rows.findIndex(event => event.candidateId === candidateId) < propose) problems.push(`${candidateId}: before proposal`)
      if (evaluatedAt >= 0 && gateAt >= 0 && gateAt < evaluatedAt) problems.push(`${candidateId}: gate before evaluation`)
      const codes = gate?.attributes.reasonCodes
      return {
        candidateId,
        preflight: preflightEvent === undefined ? null : preflightEvent.attributes.ok === true,
        evaluated: evaluatedAt >= 0,
        decision: typeof gate?.attributes.decision === 'string' ? gate.attributes.decision : null,
        reasonCodes: typeof codes === 'string' && codes.length > 0 ? codes.split(',') : [],
      }
    })
    const prepared = index(event => event.type === 'promotion.prepared')
    const committed = index(event => event.type === 'promotion.committed')
    const kept = index(event => event.type === 'profile.kept')
    const lastGate = rows.map(event => event.type).lastIndexOf('gate.decided')
    if (prepared >= 0 && (committed < prepared)) problems.push('promotion prepared but not committed after it')
    if (prepared >= 0 && prepared < lastGate) problems.push('promotion before the last gate decision')
    if (prepared >= 0 && kept >= 0) problems.push('round both promoted and kept')
    if (finish >= 0 && finish !== rows.length - 1) problems.push('events after round.finished')
    const outcome = finish < 0 ? null : rows[finish]?.attributes.decision
    return {
      roundNumber, baselineEvaluated: baseline >= 0, evidenceMined: evidence >= 0, proposed: propose >= 0, candidates,
      merged: rows.some(event => event.type === 'merge.started'),
      promotion: { prepared: prepared >= 0, committed: committed >= 0 }, kept: kept >= 0,
      outcome: typeof outcome === 'string' ? outcome : null, problems,
    }
  })
}
