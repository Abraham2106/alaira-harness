import assert from 'node:assert/strict'
import { test } from 'node:test'
import { campaignResult } from './campaign-result.ts'
import type { JournalStepRecord } from '../../../alaira-core/src/stores/journal-store.ts'

const row = (step: JournalStepRecord['step'], payload = {}): JournalStepRecord =>
  ({ campaignId: 'demo', roundNumber: 1, sequence: 1, step, at: '', payload })
const gate = row('candidate_gate')

test('separate terminal states from decisions, including resumed episodes', () => {
  assert.equal(campaignResult([], 'baseline_saturated').outcome, 'baseline-saturated')
  assert.equal(campaignResult([], 'max_rounds').outcome, 'no-decision')
  assert.equal(campaignResult([gate], 'max_rounds').outcome, 'decided')
  assert.equal(campaignResult([], 'cost_budget').outcome, 'budget-exhausted')
  assert.equal(campaignResult([gate], 'cost_budget').outcome, 'budget-exhausted')
  assert.equal(campaignResult([gate], 'rolled_back').outcome, 'rolled_back')
  assert.equal(campaignResult([gate]).outcome, 'interrupted-after-decision')
  assert.equal(campaignResult([]).outcome, 'interrupted-before-decision')
})

test('partial and corrupted metering cannot look successful', () => {
  const start = row('cost_start', { stage: 'baseline', unit: 'tokens' })
  assert.equal(campaignResult([start, gate], 'max_rounds').outcome, 'cost-unavailable')
  assert.equal(campaignResult([row('cost_observation'), gate], 'max_rounds').outcome, 'invalid-accounting')
})
