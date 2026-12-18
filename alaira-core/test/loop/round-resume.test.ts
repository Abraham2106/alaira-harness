/** Restart support: an operation a killed process left open, and the round state that lets a round continue. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from '../harness.ts'
import { replayCampaignCost } from '../../src/loop/campaign-cost.ts'
import { FileRoundStateStore } from '../../src/loop/round-state.ts'
import type { JournalStepRecord } from '../../src/stores/journal-store.ts'

let sequence = 0
function row(step: JournalStepRecord['step'], payload: Record<string, unknown>, roundNumber = 1): JournalStepRecord {
  return { sequence: ++sequence, campaignId: 'c', roundNumber, step, payload, at: '2026-12-18T00:00:00.000Z' }
}

it('reports a reservation left open at the end of the journal and accepts only a zero, incomplete abandoned receipt', () => {
  sequence = 0
  const start = row('cost_start', { unit: 'tokens', stage: 'baseline' })
  const open = replayCampaignCost([start])
  expect(open.open).toBe(start)
  expect(open).toMatchObject({ settled: false, costComplete: false, abandoned: 0 })

  const abandoned = row('cost_observation', {
    unit: 'tokens', total: 0, modelCalls: 0, complete: false, stage: 'baseline', spentCost: 0, operation: start.sequence, abandoned: true,
  })
  const closed = replayCampaignCost([start, abandoned])
  expect(closed.open).toBeUndefined()
  // Settled, so a campaign without a budget may continue, but the spend is now a lower bound.
  expect(closed).toMatchObject({ settled: true, costComplete: false, abandoned: 1 })
  expect(closed.spentCost).toBe(0)

  // The abandoned receipt does not price work: a new reservation must meter the repeated evaluation.
  const retry = row('cost_start', { unit: 'tokens', stage: 'baseline' })
  const observed = row('cost_observation', {
    unit: 'tokens', total: 7, modelCalls: 1, complete: true, stage: 'baseline', spentCost: 7, operation: retry.sequence,
  })
  const evaluated = row('evaluate', {})
  expect(replayCampaignCost([start, abandoned, evaluated]).settled).toBe(false)
  const resumed = replayCampaignCost([start, abandoned, retry, observed, evaluated])
  // Later complete receipts never make an abandoned operation's spend known again.
  expect(resumed).toMatchObject({ settled: true, costComplete: false, spentCost: 7, abandoned: 1 })

  for (const forged of [{ total: 3 }, { modelCalls: 1 }, { complete: true }, { abandoned: 'yes' }]) {
    const bad = { ...abandoned, payload: { ...abandoned.payload, ...forged } }
    expect(() => replayCampaignCost([start, bad])).toThrow('campaign-cost-invalid')
  }
})

it('does not report a reservation as open when later rows follow it', () => {
  sequence = 0
  const start = row('cost_start', { unit: 'tokens', stage: 'candidate' })
  const replay = replayCampaignCost([start, row('candidate_gate', { candidateId: 'c-r1-c1', decision: 'reject' })])
  expect(replay.open).toBeUndefined()
  expect(replay).toMatchObject({ settled: false, costComplete: false })
})

it('round state returns a value only while its bytes still match the pinned digest', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'alaira-round-state-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const store = new FileRoundStateStore(dir)
  const value = { patches: [{ relativePath: 'userland/prompts/base.txt', content: 'answer in JSON' }] }
  const digest = store.write('c-r1-c1-patches', value)
  expect(store.read('c-r1-c1-patches', digest)).toEqual(value)
  expect(store.read('c-r1-c1-patches', '0'.repeat(64))).toBeUndefined()
  expect(store.read('c-r1-c2-patches', digest)).toBeUndefined()
  await writeFile(join(dir, 'c-r1-c1-patches.json'), JSON.stringify({ patches: [] }))
  expect(store.read('c-r1-c1-patches', digest)).toBeUndefined()
  expect(() => store.write('../escape', value)).toThrow('round-state: invalid name')
})
