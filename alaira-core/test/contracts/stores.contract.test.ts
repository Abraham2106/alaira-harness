/**
 * Contract suites for every port (ADR-D5): the same clauses run against each approved implementation — the durable
 * adapter and its in-memory double. A new implementation is approved by adding it to the list for its port.
 */
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from '../harness.ts'
import type { JournalStore } from '../../src/stores/journal-store.ts'
import { SealedBudgetError, type SealedBudgetStore } from '../../src/stores/sealed-budget-store.ts'
import type { EvidenceStore } from '../../src/stores/evidence-store.ts'
import type { LedgerStore } from '../../src/stores/ledger-store.ts'
import type { ActiveProfilePointer, ProfileStore } from '../../src/stores/profile-store.ts'
import type { Clock, IdSource } from '../../src/stores/clock.ts'
import { sequentialIds, steppingClock } from '../../src/stores/clock.ts'
import { RANDOM_IDS, SYSTEM_CLOCK } from '../../src/stores/system-clock.ts'
import type { CampaignEventSink } from '../../src/events/sink.ts'
import { guardedSink, MemoryEventSink, NULL_EVENT_SINK } from '../../src/events/sink.ts'
import { campaignEvent, eventFromJournalStep } from '../../src/events/catalog.ts'
import { JsonlEventSink } from '../../src/events/jsonl-sink.ts'
import { SelfImprovingJournal } from '../../src/loop/journal.ts'
import { SealedCheckpointBudget } from '../../src/tasks/sealed-budget.ts'
import { CampaignEvidenceStore, type CampaignEvidenceKey } from '../../src/tasks/campaign-evidence.ts'
import { ExperimentLedger, type ExperimentEntry } from '../../src/ledger/ledger.ts'
import { ActiveHarnessPointer, ModelHarnessProfileStore, computeProfileDigest } from '../../src/userland/index.ts'
import { MemoryEvidence, MemoryJournal, MemoryPointer, MemoryProfiles, MemorySealedBudget } from './doubles.ts'

async function temp(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  return dir
}

const closing = <T extends { close(): void }>(value: T): T => { onTestFinished(() => { try { value.close() } catch (_closeError) { /* already closed */ } }); return value }

// ---------------------------------------------------------------------------------------------------- JournalStore
const journals: [string, () => Promise<JournalStore>][] = [
  ['SelfImprovingJournal', async () => closing(await SelfImprovingJournal.open(join(await temp('alaira-c-journal-'), 'j.sqlite')))],
  ['MemoryJournal', async () => new MemoryJournal(steppingClock('2026-01-01T00:00:00.000Z'))],
]
for (const [name, make] of journals) {
  it(`JournalStore contract: ${name} appends in order and resumes from the last step`, async () => {
    const journal = await make()
    expect(journal.resumeState('c1')).toBe(null)
    expect(journal.lastRoundNumber('c1')).toBe(0)
    const first = journal.appendStep('c1', 1, 'round_start', { roundId: 'c1-r1' })
    journal.appendStep('c2', 1, 'round_start')
    const third = journal.appendStep('c1', 2, 'evaluate', { ok: true })
    expect([first.sequence, third.sequence]).toEqual([1, 3])
    expect(first.payload.roundId).toBe('c1-r1')
    expect(Number.isNaN(Date.parse(first.at))).toBe(false)
    expect(journal.readSteps().map(row => row.sequence)).toEqual([1, 2, 3])
    expect(journal.resumeState('c1')?.lastStep).toBe('evaluate')
    expect(journal.lastRoundNumber('c1')).toBe(2)
    expect(() => journal.appendStep('c1', 2, 'evaluate', { digest: 'x' })).toThrow('digest')
  })

  it(`JournalStore contract: ${name} promotion keys are deterministic and idempotent`, async () => {
    const journal = await make()
    const key = journal.promotionKey('c1', 1, 'promote', 'a'.repeat(64))
    expect(key).toBe(journal.promotionKey('c1', 1, 'promote', 'a'.repeat(64)))
    expect(key).not.toBe(journal.promotionKey('c1', 2, 'promote', 'a'.repeat(64)))
    expect(journal.hasPromotion(key)).toBe(false)
    journal.commitPromotion(key, 1)
    journal.commitPromotion(key, 1)
    expect(journal.hasPromotion(key)).toBe(true)
    expect(journal.listPromotionKeys()).toEqual([key])
  })
}

// ----------------------------------------------------------------------------------------------- SealedBudgetStore
const policy = 'f'.repeat(64)
const budgets: [string, (maximum: number) => Promise<SealedBudgetStore>][] = [
  ['SealedCheckpointBudget', async maximum => closing(new SealedCheckpointBudget(join(await temp('alaira-c-budget-'), 'b.sqlite'), policy, maximum))],
  ['MemorySealedBudget', async maximum => new MemorySealedBudget(policy, maximum)],
]
for (const [name, make] of budgets) {
  it(`SealedBudgetStore contract: ${name} consumes once, caps queries and never refunds`, async () => {
    const budget = await make(2)
    budget.reserve('k1', 'a'.repeat(64))
    expect(() => budget.read('k1')).toThrow()
    const code = (fn: () => void) => { try { fn(); return null } catch (error) { return error instanceof SealedBudgetError ? error.code : 'other' } }
    expect(code(() => budget.reserve('k1', 'a'.repeat(64)))).toBe('CONSUMED')
    budget.settle('k1', '{"status":"completed"}')
    expect(budget.read('k1')).toEqual({ receipt: '{"status":"completed"}', executionDigest: 'a'.repeat(64), policyDigest: policy })
    budget.reserve('k2', 'b'.repeat(64))
    expect(code(() => budget.reserve('k3', 'c'.repeat(64)))).toBe('EXHAUSTED')
    expect(code(() => budget.reserve('k1', 'a'.repeat(64)))).toBe('CONSUMED')
  })
}

// --------------------------------------------------------------------------------------------------- EvidenceStore
const evidenceKey = (repetition: number): CampaignEvidenceKey => ({
  evaluationId: 'eval', partition: 'heldIn', taskId: 'task', taskVersion: '1.0.0', repetition, seed: 7,
  profileDigest: 'a'.repeat(64), comparison: { planDigest: 'b'.repeat(64), modelDigest: 'c'.repeat(64), evaluatorDigest: 'd'.repeat(64) },
})
const evidenceStores: [string, () => Promise<EvidenceStore>][] = [
  ['CampaignEvidenceStore', async () => closing(new CampaignEvidenceStore(join(await temp('alaira-c-evidence-'), 'e.sqlite')))],
  ['MemoryEvidence', async () => new MemoryEvidence()],
]
for (const [name, make] of evidenceStores) {
  it(`EvidenceStore contract: ${name} reserves before settling, exactly once, content-free`, async () => {
    const store = await make()
    const cost = { unit: 'tokens' as const, total: 9, modelCalls: 1, complete: true }
    expect(() => store.settle(evidenceKey(1), { status: 'pass', cost })).toThrow()
    store.reserve(evidenceKey(1))
    expect(() => store.reserve(evidenceKey(1))).toThrow()
    expect(store.read('eval').map(row => row.state)).toEqual(['reserved'])
    store.settle(evidenceKey(1), { status: 'pass', cost, usage: { inputTokens: 4, outputTokens: 5 } })
    expect(() => store.settle(evidenceKey(1), { status: 'pass', cost })).toThrow()
    store.reserve(evidenceKey(2))
    store.settle(evidenceKey(2), { status: null, cost, failed: true })
    const rows = store.read('eval')
    expect(rows.map(row => [row.key.repetition, row.state, row.status])).toEqual([[1, 'completed', 'pass'], [2, 'failed', null]])
    expect(rows[0]?.usage).toEqual({ inputTokens: 4, outputTokens: 5 })
    expect(store.read('other')).toEqual([])
  })
}

// ----------------------------------------------------------------------------------------------------- LedgerStore
const zero = '0'.repeat(64)
const entry = (candidateId: string, decision: ExperimentEntry['decision']): ExperimentEntry => ({
  roundId: 'r1', candidateId, diffDigest: zero,
  auditRecord: { runId: 'run', driverId: 'driver', origin: 'evaluation', phase: 'completed', at: '1970-01-01T00:00:00.000Z',
    native: { engine: 'scripted', version: '1.0.0', modelDigest: zero }, usage: { inputTokens: 1, outputTokens: 1, latencyMs: 1 } },
  partitionMetrics: { heldIn: { meanP: 0.5, cost: 1, violations: 0 }, heldOut: { meanP: 0.5, cost: 1, violations: 0 } },
  gateVersion: 'g', driverVersion: '1', driverFingerprint: zero, seeds: { heldIn: zero, heldOut: zero, sealed: zero },
  decision, reasonCodes: decision === 'reject' ? ['R1'] : [],
})
const ledgers: [string, () => Promise<LedgerStore>][] = [
  ['ExperimentLedger', async () => closing(await ExperimentLedger.open(join(await temp('alaira-c-ledger-'), 'l.sqlite'), 100))],
]
for (const [name, make] of ledgers) {
  it(`LedgerStore contract: ${name} is an append-only hash chain guarded by the expected tip`, async () => {
    const ledger = await make()
    expect(ledger.read()).toEqual([])
    const first = ledger.appendCandidate(entry('c1', 'reject'))
    const second = ledger.appendCandidate(entry('c2', 'keep'), first.digest)
    expect(ledger.read().map(row => row.sequence)).toEqual([1, 2])
    expect(second.previous).toBe(first.digest)
    expect(first.digest).not.toBe(second.digest)
    expect(() => ledger.appendCandidate(entry('c3', 'reject'), first.digest)).toThrow()
    expect(() => ledger.appendCandidate({ ...entry('c4', 'reject'), prompt: 'secret' } as never)).toThrow()
    expect(ledger.read()).toHaveLength(2)
  })
}

it('reserves the verified tip against another ledger connection until publication ends', async () => {
  const path = join(await temp('alaira-c-ledger-fence-'), 'l.sqlite')
  const ledger = closing(await ExperimentLedger.open(path, 100))
  const peer = closing(await ExperimentLedger.open(path, 100))
  const first = ledger.appendCandidate(entry('c1', 'keep'))
  const reservation = ledger.holdCurrentTip(first.digest)
  try {
    expect(() => peer.appendCandidate(entry('c2', 'keep'), first.digest)).toThrow('locked')
    expect(peer.read()).toEqual([first])
  } finally {
    reservation[Symbol.dispose]()
  }
  const second = peer.appendCandidate(entry('c2', 'keep'), first.digest)
  expect(() => ledger.holdCurrentTip(first.digest)).toThrow('tip changed')
  const resumed = ledger.holdCurrentTip(second.digest)
  resumed[Symbol.dispose]()
  resumed[Symbol.dispose]()
  expect(peer.appendCandidate(entry('c3', 'keep'), second.digest).sequence).toBe(3)
})

// ----------------------------------------------------------------------------------- ProfileStore + ActiveProfilePointer
interface ProfileFixture { readonly store: ProfileStore, readonly pointer: ActiveProfilePointer, readonly digests: readonly [string, string] }
const profileFixtures: [string, () => Promise<ProfileFixture>][] = [
  ['ModelHarnessProfileStore + ActiveHarnessPointer', async () => {
    const workspace = await temp('alaira-c-profile-')
    await mkdir(join(workspace, 'userland', 'prompts'), { recursive: true })
    const store = await ModelHarnessProfileStore.open(join(workspace, 'store'), workspace)
    const digests: string[] = []
    for (const [revision, text] of [[1, 'v1\n'], [2, 'v2\n']] as const) {
      await writeFile(join(workspace, 'userland', 'prompts', 'system.txt'), text)
      const body = { version: 1 as const, identity: { driverId: 'd', modelId: 'm' }, revision,
        artifacts: [{ path: 'userland/prompts/system.txt', digest: createHash('sha256').update(text).digest('hex') }], context: {} }
      digests.push((await store.archive({ ...body, digest: computeProfileDigest(body) })).digest)
    }
    const pointer = await ActiveHarnessPointer.open(join(workspace, 'pointer.json'), store)
    return { store, pointer, digests: [digests[0]!, digests[1]!] }
  }],
  ['MemoryProfiles + MemoryPointer', async () => {
    const store = new MemoryProfiles()
    for (const digest of ['1'.repeat(64), '2'.repeat(64)]) {
      store.profiles.set(digest, { version: 1, identity: { driverId: 'd', modelId: 'm' }, revision: 1, artifacts: [], context: {}, digest })
    }
    return { store, pointer: new MemoryPointer(store), digests: ['1'.repeat(64), '2'.repeat(64)] }
  }],
]
for (const [name, make] of profileFixtures) {
  it(`ProfileStore/ActiveProfilePointer contract: ${name} resolves by digest and moves the pointer only to known revisions`, async () => {
    const { store, pointer, digests: [first, second] } = await make()
    expect((await store.get(first)).digest).toBe(first)
    expect((await store.resolveByDigest(second)).digest).toBe(second)
    await expect(store.get('9'.repeat(64))).rejects.toThrow()
    expect(pointer.active).toBe(null)
    await pointer.activate(first)
    const activated = await pointer.activate(second, 'e'.repeat(64))
    expect(activated).toEqual({ version: 1, profileDigest: second, markDigest: 'e'.repeat(64), revertDigest: first })
    await expect(pointer.activate('9'.repeat(64))).rejects.toThrow()
    expect(pointer.active?.profileDigest).toBe(second)
    expect(await pointer.restore(first)).toEqual({ version: 1, profileDigest: first })
    expect(pointer.active?.profileDigest).toBe(first)
  })
}

// ----------------------------------------------------------------------------------------------- CampaignEventSink
const sampleEvents = () => [
  campaignEvent('campaign.started', 'c1', 'e0', '2026-01-01T00:00:00.000Z', {}),
  eventFromJournalStep({ sequence: 1, campaignId: 'c1', roundNumber: 1, step: 'round_start', payload: {}, at: '2026-01-01T00:00:01.000Z' }, 'e1'),
]
const sinks: [string, () => Promise<CampaignEventSink>][] = [
  ['MemoryEventSink', async () => new MemoryEventSink()],
  ['NULL_EVENT_SINK', async () => NULL_EVENT_SINK],
  ['JsonlEventSink', async () => closing(new JsonlEventSink(join(await temp('alaira-c-sink-'), 'events.jsonl')))],
  ['guardedSink(throwing)', async () => guardedSink([{ publish() { throw new Error('x') }, async flush() { throw new Error('y') } }])],
]
for (const [name, make] of sinks) {
  it(`CampaignEventSink contract: ${name} accepts valid events without throwing and flush resolves`, async () => {
    const sink = await make()
    for (const event of sampleEvents()) sink.publish(event)
    await sink.flush()
    await sink.flush()
  })
}

// ------------------------------------------------------------------------------------------------- Clock, IdSource
const clocks: [string, () => Clock][] = [['SYSTEM_CLOCK', () => SYSTEM_CLOCK], ['steppingClock', () => steppingClock('2026-01-01T00:00:00.000Z')]]
for (const [name, make] of clocks) {
  it(`Clock contract: ${name} returns ISO-8601 UTC times that never go backwards`, () => {
    const clock = make()
    const times = Array.from({ length: 50 }, () => clock.now())
    for (const time of times) expect(time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    for (let index = 1; index < times.length; index++) expect(Date.parse(times[index]!) >= Date.parse(times[index - 1]!)).toBe(true)
  })
}
const idSources: [string, () => IdSource][] = [['RANDOM_IDS', () => RANDOM_IDS], ['sequentialIds', () => sequentialIds('t')]]
for (const [name, make] of idSources) {
  it(`IdSource contract: ${name} never repeats`, () => {
    const ids = make()
    const values = Array.from({ length: 1000 }, () => ids.next())
    expect(new Set(values).size).toBe(1000)
  })
}
