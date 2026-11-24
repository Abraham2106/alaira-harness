/**
 * Optional OpenTelemetry exporter for campaign events (ADR-D7). Turns the event stream into OTLP/JSON spans:
 * campaign → round → reconstructed executor evaluation (`invoke_agent`), with every other event attached as a span
 * event. No message content, tool arguments or tool results are ever exported — events do not carry them, and only
 * the sanitized attributes of the core catalog are copied.
 *
 * Telemetry is off by default in Alaira: this sink only exists when a configuration creates it, and it refuses any
 * collector that is not on the loopback interface unless `allowRemote` is set explicitly.
 */
import { createHash } from 'node:crypto'
import type { CampaignEvent, EventAttributeValue } from '../../../src/events/catalog.ts'
import type { CampaignEventSink } from '../../../src/events/sink.ts'

/** Semantic-conventions version this exporter implements; changing it is a reviewed change (ADR-D7). */
export const OTEL_SCHEMA_URL = 'https://opentelemetry.io/schemas/1.37.0'
export const SCOPE = { name: '@alaira/otel', version: '0.1.0' } as const

export type OtlpValue = { stringValue: string } | { intValue: string } | { doubleValue: number } | { boolValue: boolean }
export interface OtlpAttribute { readonly key: string, readonly value: OtlpValue }

export interface OtlpSpan {
  readonly traceId: string
  readonly spanId: string
  readonly parentSpanId?: string
  readonly name: string
  readonly kind: 1 | 3
  readonly startTimeUnixNano: string
  endTimeUnixNano: string
  readonly attributes: OtlpAttribute[]
  readonly events: { name: string, timeUnixNano: string, attributes: OtlpAttribute[] }[]
  status: { code: 0 | 1 | 2 }
}

const hex = (text: string, length: number) => createHash('sha256').update(text).digest('hex').slice(0, length)
const nanos = (iso: string) => (BigInt(Date.parse(iso)) * 1_000_000n).toString()

function value(input: EventAttributeValue): OtlpValue | null {
  if (input === null) return null
  if (typeof input === 'string') return { stringValue: input }
  if (typeof input === 'boolean') return { boolValue: input }
  return Number.isInteger(input) ? { intValue: String(input) } : { doubleValue: input }
}

function attributes(entries: Record<string, EventAttributeValue | undefined>): OtlpAttribute[] {
  const out: OtlpAttribute[] = []
  for (const [key, raw] of Object.entries(entries)) {
    if (raw === undefined) continue
    const converted = value(raw)
    if (converted !== null) out.push({ key, value: converted })
  }
  return out
}

function eventAttributes(event: CampaignEvent): OtlpAttribute[] {
  const copied: Record<string, EventAttributeValue> = {}
  for (const [key, raw] of Object.entries(event.attributes)) copied[`alaira.event.${key}`] = raw
  return attributes({
    'alaira.event.type': event.type,
    'alaira.journal.sequence': event.journalSequence,
    'alaira.candidate.id': event.candidateId,
    ...copied,
  })
}

/**
 * Incremental event → span assembly. Pure apart from its own state; `push` returns spans that just closed.
 */
export class SpanAssembler {
  private campaign: OtlpSpan | null = null
  private round: OtlpSpan | null = null
  private evaluation: OtlpSpan | null = null

  push(event: CampaignEvent): OtlpSpan[] {
    const traceId = hex(`trace:${event.campaignId}`, 32)
    const at = nanos(event.at)
    const closed: OtlpSpan[] = []
    const open = (name: string, key: string, parent: OtlpSpan | null, extra: Record<string, EventAttributeValue | undefined>): OtlpSpan => ({
      traceId, spanId: hex(`span:${event.campaignId}:${key}:${event.eventId}`, 16),
      ...(parent === null ? {} : { parentSpanId: parent.spanId }),
      name, kind: 1, startTimeUnixNano: at, endTimeUnixNano: at,
      attributes: attributes({ 'alaira.campaign.id': event.campaignId, 'alaira.round.number': event.roundNumber, ...extra }),
      events: [], status: { code: 0 },
    })
    const close = (span: OtlpSpan | null, error = false) => {
      if (span === null) return
      span.endTimeUnixNano = at
      span.status = { code: error ? 2 : 1 }
      closed.push(span)
    }
    const annotate = () => {
      const target = this.evaluation ?? this.round ?? this.campaign
      target?.events.push({ name: event.type, timeUnixNano: at, attributes: eventAttributes(event) })
    }

    switch (event.type) {
      case 'campaign.started':
        this.campaign = open('alaira.campaign', 'campaign', null, {})
        annotate()
        break
      case 'round.started':
        close(this.round)
        this.round = open('alaira.round', `round-${event.roundNumber}`, this.campaign, {})
        break
      case 'evaluation.started': {
        const stage = event.attributes.stage
        this.evaluation = open('invoke_agent executor', `evaluation-${event.journalSequence}`, this.round ?? this.campaign, {
          'gen_ai.operation.name': 'invoke_agent', 'gen_ai.agent.name': 'executor',
          'alaira.evaluation.stage': typeof stage === 'string' ? stage : undefined, 'alaira.reconstructed': true,
        })
        break
      }
      case 'cost.observed':
      case 'evaluation.interrupted': {
        annotate()
        const total = event.attributes.total
        if (this.evaluation !== null && typeof total === 'number') {
          this.evaluation.attributes.push({ key: 'alaira.cost.tokens', value: { intValue: String(total) } })
        }
        close(this.evaluation, event.type === 'evaluation.interrupted')
        this.evaluation = null
        break
      }
      case 'round.finished':
        annotate()
        close(this.evaluation)
        this.evaluation = null
        close(this.round)
        this.round = null
        break
      case 'campaign.stopped':
      case 'campaign.failed':
        annotate()
        close(this.evaluation, event.type === 'campaign.failed')
        close(this.round, event.type === 'campaign.failed')
        close(this.campaign, event.type === 'campaign.failed')
        this.evaluation = this.round = this.campaign = null
        break
      default:
        annotate()
    }
    return closed
  }
}

export interface OtelExporterOptions {
  /** Collector base URL; spans are posted to `<endpoint>/v1/traces`. */
  readonly endpoint: string
  /** Allow a collector outside the loopback interface. Off by default; never point it at reserved-task runs. */
  readonly allowRemote?: boolean
  readonly serviceName?: string
  /** Injected for tests. */
  readonly fetch?: typeof fetch
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

/** Campaign event sink that exports closed spans to an OTLP/HTTP JSON collector on `flush`. */
export class OtelEventExporter implements CampaignEventSink {
  private readonly assembler = new SpanAssembler()
  private readonly queue: OtlpSpan[] = []
  private readonly url: string
  private readonly send: typeof fetch
  private readonly serviceName: string

  constructor(options: OtelExporterOptions) {
    const url = new URL(options.endpoint)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('alaira-otel: endpoint must be http(s)')
    if (options.allowRemote !== true && !LOOPBACK.has(url.hostname)) {
      throw new Error('alaira-otel: collector must be on loopback unless allowRemote is set')
    }
    this.url = new URL('v1/traces', url.href.endsWith('/') ? url.href : `${url.href}/`).href
    this.send = options.fetch ?? fetch
    this.serviceName = options.serviceName ?? 'alaira-campaign'
  }

  publish(event: CampaignEvent): void {
    this.queue.push(...this.assembler.push(event))
  }

  /** Body for the queued spans, exposed for inspection and tests. */
  body(spans: readonly OtlpSpan[]): unknown {
    return {
      resourceSpans: [{
        resource: { attributes: attributes({ 'service.name': this.serviceName }) },
        scopeSpans: [{ scope: SCOPE, schemaUrl: OTEL_SCHEMA_URL, spans }],
      }],
    }
  }

  async flush(): Promise<void> {
    if (this.queue.length === 0) return
    const spans = this.queue.splice(0)
    const response = await this.send(this.url, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(this.body(spans)),
    })
    if (!response.ok) throw new Error(`alaira-otel: collector answered ${response.status}`)
  }
}
