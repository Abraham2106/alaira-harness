/** ADR-D6: event catalog, sanitization, guarded sinks, JSONL sink and run manifest. */
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from '../harness.ts'
import {
  eventAttributes, eventFromJournalStep, FORBIDDEN_EVENT_KEYS, isPublishable, JOURNAL_STEP_EVENTS,
  type CampaignEvent,
} from '../../src/events/catalog.ts'
import { guardedSink, MemoryEventSink, type CampaignEventSink } from '../../src/events/sink.ts'
import { JsonlEventSink } from '../../src/events/jsonl-sink.ts'
import { readRunManifest, runManifestDigest, writeRunManifest, type RunManifest } from '../../src/events/manifest.ts'
import { observeJournal } from '../../src/events/journal-bridge.ts'
import { JOURNAL_STEP_NAMES, type JournalStepRecord, type JournalStore } from '../../src/stores/journal-store.ts'

async function temp(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  return dir
}

const record = (payload: Record<string, unknown>): JournalStepRecord => ({
  sequence: 7, campaignId: 'c1', roundNumber: 2, step: 'candidate_gate', payload, at: '2026-01-01T00:00:00.000Z',
})

it('maps every journal step to an event type', () => {
  for (const step of JOURNAL_STEP_NAMES) expect(typeof JOURNAL_STEP_EVENTS[step]).toBe('string')
})

it('drops forbidden keys at any depth and bounds the rest', () => {
  const attributes = eventAttributes({
    candidateId: 'c1-r2-c1',
    prompt: 'secret', nested: { transcript: 'secret', ok: 1, deeper: { messages: ['secret'], fine: true } },
    reasonCodes: ['R1', 'R3'], groups: [{ toolOutput: 'secret' }], long: 'x'.repeat(1000), bad: Number.NaN,
  })
  expect(JSON.stringify(attributes)).not.toContain('secret')
  expect(attributes['nested.ok']).toBe(1)
  expect(attributes['nested.deeper.fine']).toBe(true)
  expect(attributes.reasonCodes).toBe('R1,R3')
  expect(attributes['groups.count']).toBe(1)
  expect(String(attributes.long).length).toBeLessThan(300)
  expect(attributes.bad).toBe(null)
  expect(FORBIDDEN_EVENT_KEYS.has('prompt')).toBe(true)
})

it('derives a linked event from a journal record', () => {
  const event = eventFromJournalStep(record({ candidateId: 'c1-r2-c1', decision: 'reject', prompt: 'x' }), 'e1')
  expect(event.type).toBe('gate.decided')
  expect(event.journalSequence).toBe(7)
  expect(event.candidateId).toBe('c1-r2-c1')
  expect(event.attributes.decision).toBe('reject')
  expect(isPublishable(event)).toBe(true)
  expect(isPublishable({ ...event, attributes: { 'a.prompt': 'x' } })).toBe(false)
})

it('guarded sink disables only the failing sink and reports once', async () => {
  const good = new MemoryEventSink()
  let badCalls = 0
  const bad: CampaignEventSink = { publish() { badCalls++; throw new Error('down') }, async flush() {} }
  const failures: unknown[] = []
  const sink = guardedSink([bad, good], error => failures.push(error))
  const event = eventFromJournalStep(record({}), 'e1')
  sink.publish(event)
  sink.publish(event)
  await sink.flush()
  expect(badCalls).toBe(1)
  expect(good.events).toHaveLength(2)
  expect(failures).toHaveLength(1)
})

it('journal bridge publishes after append and passes everything else through', () => {
  const rows: JournalStepRecord[] = []
  const journal: JournalStore = {
    appendStep(campaignId, roundNumber, step, payload = {}) {
      const row = { sequence: rows.length + 1, campaignId, roundNumber, step, payload, at: '2026-01-01T00:00:00.000Z' }
      rows.push(row)
      return row
    },
    readSteps: () => rows, resumeState: () => null, promotionKey: () => 'k', hasPromotion: () => false,
    commitPromotion() {}, listPromotionKeys: () => [], lastRoundNumber: () => 0,
  }
  const sink = new MemoryEventSink()
  let id = 0
  const observed = observeJournal(journal, { publish(event) { sink.publish(event); throw new Error('ignored') }, flush: async () => {} }, () => `e${++id}`)
  const row = observed.appendStep('c1', 1, 'round_start', { roundId: 'c1-r1' })
  expect(row.sequence).toBe(1)
  expect(sink.events.map(event => [event.eventId, event.type])).toEqual([['e1', 'round.started']])
  expect(observed.readSteps()).toBe(rows)
})

it('JSONL sink appends one parseable event per line and refuses forbidden attributes', async () => {
  const dir = await temp('alaira-events-jsonl-')
  const path = join(dir, 'events', 'c1.jsonl')
  const sink = new JsonlEventSink(path)
  const event = eventFromJournalStep(record({ decision: 'accept' }), 'e1')
  sink.publish(event)
  sink.publish({ ...event, eventId: 'e2' })
  expect(() => sink.publish({ ...event, attributes: { prompt: 'x' } } as CampaignEvent)).toThrow('forbidden')
  sink.close()
  const lines = (await readFile(path, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as CampaignEvent)
  expect(lines.map(line => line.eventId)).toEqual(['e1', 'e2'])
  expect(() => new JsonlEventSink('relative.jsonl')).toThrow('absolute')
})

const hash = (c: string) => c.repeat(64)
const manifest: RunManifest = {
  version: 1, campaignId: 'c1', createdAt: '2026-01-01T00:00:00.000Z',
  core: { commit: 'abc123', version: '0.1.0' },
  host: { name: 'dsh-sdk', version: '0.1.0' },
  model: { provider: 'deepseek', model: 'deepseek-chat', identitySource: 'host-observed' },
  evaluator: { version: '1', fingerprint: hash('a') },
  tasks: { catalogHash: hash('b'), splitsHash: hash('c'), partitionSeed: 'seed-1' },
  plan: { planDigest: hash('d'), repetitions: 3 },
  profile: { baseDigest: hash('e') },
  proposer: { kind: 'scripted', temperature: 0 },
  gate: { version: 'D10', rules: ['R1', 'R2', 'R3', 'R4', 'R5'], rho: 0.1 },
  exporters: ['jsonl'],
}

it('writes a validated manifest once and returns a stable digest', async () => {
  const dir = await temp('alaira-manifest-')
  const path = join(dir, 'manifest.json')
  const digest = await writeRunManifest(path, manifest)
  expect(digest).toBe(runManifestDigest(manifest))
  expect(digest).toBe(runManifestDigest({ ...manifest, exporters: ['jsonl'] }))
  await expect(writeRunManifest(path, manifest)).rejects.toThrow()
  await expect(writeRunManifest(join(dir, 'm2.json'), { ...manifest, campaignId: 'bad id!' })).rejects.toThrow()
  expect(JSON.parse(await readFile(path, 'utf8')).campaignId).toBe('c1')
})

it('publishes one complete manifest and ignores interrupted staging files', async () => {
  const dir = await temp('alaira-manifest-race-')
  const path = join(dir, 'manifest.json')
  await writeFile(path + '.old.pending', '{"partial":')
  expect(await readRunManifest(path)).toBe(null)
  const variants = [manifest, { ...manifest, campaignId: 'second' }]
  const decisions = await Promise.allSettled(variants.map(value => writeRunManifest(path, value)))
  const winners = decisions.flatMap((decision, index) => decision.status === 'fulfilled' ? [index] : [])
  expect(winners).toHaveLength(1)
  expect(await readRunManifest(path)).toEqual(variants[winners[0]!])
  expect((await readdir(dir)).sort()).toEqual(['manifest.json','manifest.json.old.pending'])
  await writeFile(path, '{"partial":')
  await expect(readRunManifest(path)).rejects.toThrow()
})
