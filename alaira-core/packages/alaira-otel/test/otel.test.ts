/** ADR-D7: event stream → OTLP spans; loopback only by default; nothing reserved exported. */
import { expect, it } from '../../../test/harness.ts'
import { campaignEvent, eventFromJournalStep, type CampaignEvent } from '../../../src/events/catalog.ts'
import type { JournalStepName } from '../../../src/stores/journal-store.ts'
import { guardedSink } from '../../../src/events/sink.ts'
import { OTEL_SCHEMA_URL, OtelEventExporter, SpanAssembler, type OtlpSpan } from '../src/index.ts'

let sequence = 0
const at = (second: number) => `2026-01-01T00:00:${String(second).padStart(2, '0')}.000Z`
const step = (name: JournalStepName, round: number, second: number, payload: Record<string, unknown> = {}): CampaignEvent =>
  eventFromJournalStep({ sequence: ++sequence, campaignId: 'c1', roundNumber: round, step: name, payload, at: at(second) }, `e${sequence}`)

function campaign(): CampaignEvent[] {
  return [
    campaignEvent('campaign.started', 'c1', 'e0', at(0), { maxRounds: 1 }),
    step('round_start', 1, 1),
    step('cost_start', 1, 2, { stage: 'baseline', unit: 'tokens' }),
    step('cost_observation', 1, 5, { unit: 'tokens', total: 1200, complete: true, prompt: 'secret prompt' }),
    step('candidate_gate', 1, 6, { candidateId: 'c1-r1-c1', decision: 'reject', reasonCodes: ['R1'] }),
    step('round_complete', 1, 7, { decision: 'kept' }),
    step('campaign_stop', 1, 8, { reason: 'max_rounds' }),
  ]
}

function spans(): OtlpSpan[] {
  const assembler = new SpanAssembler()
  return campaign().flatMap(event => assembler.push(event))
}

it('builds a campaign → round → executor span tree with GenAI attributes', () => {
  const all = spans()
  const byName = Object.fromEntries(all.map(span => [span.name, span]))
  expect(Object.keys(byName).sort()).toEqual(['alaira.campaign', 'alaira.round', 'invoke_agent executor'])
  const campaignSpan = byName['alaira.campaign']!
  const round = byName['alaira.round']!
  const evaluation = byName['invoke_agent executor']!
  expect(round.parentSpanId).toBe(campaignSpan.spanId)
  expect(evaluation.parentSpanId).toBe(round.spanId)
  expect(new Set(all.map(span => span.traceId)).size).toBe(1)
  const attr = (span: OtlpSpan, key: string) => span.attributes.find(entry => entry.key === key)?.value
  expect(attr(evaluation, 'gen_ai.operation.name')).toEqual({ stringValue: 'invoke_agent' })
  expect(attr(evaluation, 'alaira.reconstructed')).toEqual({ boolValue: true })
  expect(attr(evaluation, 'alaira.cost.tokens')).toEqual({ intValue: '1200' })
  expect(round.events.map(event => event.name)).toEqual(['gate.decided', 'round.finished'])
  expect(BigInt(evaluation.endTimeUnixNano) - BigInt(evaluation.startTimeUnixNano)).toBe(3_000_000_000n)
  expect(all.every(span => span.status.code === 1)).toBe(true)
  expect(JSON.stringify(all)).not.toContain('secret prompt')
})

it('posts OTLP JSON to a loopback collector on flush', async () => {
  const posts: { url: string, body: any }[] = []
  const exporter = new OtelEventExporter({
    endpoint: 'http://127.0.0.1:4318',
    fetch: (async (url: string, init: RequestInit) => {
      posts.push({ url, body: JSON.parse(String(init.body)) })
      return new Response(null, { status: 200 })
    }) as typeof fetch,
  })
  for (const event of campaign()) exporter.publish(event)
  await exporter.flush()
  await exporter.flush()
  expect(posts).toHaveLength(1)
  expect(posts[0]!.url).toBe('http://127.0.0.1:4318/v1/traces')
  const scope = posts[0]!.body.resourceSpans[0].scopeSpans[0]
  expect(scope.schemaUrl).toBe(OTEL_SCHEMA_URL)
  expect(scope.spans).toHaveLength(3)
})

it('refuses remote collectors unless allowed, and a failing collector is contained by the guarded sink', async () => {
  expect(() => new OtelEventExporter({ endpoint: 'https://collector.example.com' })).toThrow('loopback')
  expect(() => new OtelEventExporter({ endpoint: 'https://collector.example.com', allowRemote: true })).not.toThrow()
  const failures: unknown[] = []
  const exporter = new OtelEventExporter({
    endpoint: 'http://localhost:4318', fetch: (async () => new Response(null, { status: 503 })) as unknown as typeof fetch,
  })
  const sink = guardedSink([exporter], error => failures.push(error))
  for (const event of campaign()) sink.publish(event)
  await sink.flush()
  expect(failures).toHaveLength(1)
  expect(String(failures[0])).toContain('503')
})
