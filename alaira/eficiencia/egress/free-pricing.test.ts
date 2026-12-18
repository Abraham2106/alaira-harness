import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertContextWindow, assertFreeModels, checkFreeCampaign, selectUpstream } from './upstream.ts'

const actor = { id: 'actor', pricing: { input: '0', output: '0.00' } }
const proposer = { id: 'proposer', pricing: { input: 0, output: 0 } }

test('accepts an explicitly free pair or shared model', () => {
  assertFreeModels({ data: [actor, proposer] }, ['actor', 'proposer'])
  assertFreeModels({ data: [actor] }, ['actor', 'actor'])
})

test('refuses missing, ambiguous, malformed or paid rates for either role', () => {
  for (const pricing of [null, {}, { input: '0' }, { input: '', output: 0 }, { input: 0, output: false },
    { input: '0.0000001', output: '0' }, { input: '0', output: '0.0000005' }, { ...actor.pricing, web_search: '2.5' }]) {
    assert.throws(() => assertFreeModels({ data: [actor, { ...proposer, pricing }] }, ['actor', 'proposer']))
    assert.throws(() => assertFreeModels({ data: [{ ...actor, pricing }, proposer] }, ['actor', 'proposer']))
  }
  for (const data of [null, [], [actor, actor]]) assert.throws(() => assertFreeModels({ data }, ['actor']))
})

test('rejects a different upstream before contacting it', async () => {
  await assert.rejects(checkFreeCampaign(selectUpstream({ ALAIRA_PROVIDER: 'openrouter' }), ['actor']), /requires Vercel/)
})

test('refuses a declared DSH context window larger than the catalog window of the acting model', () => {
  const catalog = { data: [{ ...actor, context_window: 256_000 }, { ...proposer }] }
  assertContextWindow(catalog, 'actor', 256_000)
  assertContextWindow(catalog, 'actor', 128_000)
  assert.throws(() => assertContextWindow(catalog, 'actor', 1_048_576), /accepts 256000 context tokens.*set model\.contextWindow/)
  // Without an advertised window there is nothing to compare against.
  assertContextWindow(catalog, 'proposer', 1_048_576)
  assertContextWindow({ data: null }, 'actor', 1_048_576)
})
