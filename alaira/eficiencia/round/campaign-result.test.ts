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
  assert.equal(campaignResult([], 'evaluation_only').outcome, 'evaluated')
  assert.equal(campaignResult([gate], 'rolled_back').outcome, 'rolled_back')
  assert.equal(campaignResult([gate]).outcome, 'interrupted-after-decision')
  assert.equal(campaignResult([]).outcome, 'interrupted-before-decision')
})

test('partial and corrupted metering cannot look successful', () => {
  const start = row('cost_start', { stage: 'baseline', unit: 'tokens' })
  assert.equal(campaignResult([start, gate], 'max_rounds').outcome, 'cost-unavailable')
  assert.equal(campaignResult([row('cost_observation'), gate], 'max_rounds').outcome, 'invalid-accounting')
  // An evaluation-only stop is a success only with settled accounting.
  assert.equal(campaignResult([start, row('evaluate')], 'evaluation_only').outcome, 'cost-unavailable')
})

test('a decision after an abandoned operation keeps its outcome and reports the spend as a lower bound', () => {
  const at = (sequence: number, step: JournalStepRecord['step'], payload = {}): JournalStepRecord =>
    ({ campaignId: 'demo', roundNumber: 1, sequence, step, at: '', payload })
  const steps = [
    at(1, 'cost_start', { unit: 'tokens', stage: 'baseline' }),
    at(2, 'cost_observation', { unit: 'tokens', total: 0, modelCalls: 0, complete: false, stage: 'baseline', spentCost: 0, operation: 1, abandoned: true }),
    at(3, 'cost_start', { unit: 'tokens', stage: 'baseline' }),
    at(4, 'cost_observation', { unit: 'tokens', total: 7, modelCalls: 1, complete: true, stage: 'baseline', spentCost: 7, operation: 3 }),
    at(5, 'evaluate'),
    at(6, 'candidate_gate'),
  ]
  const result = campaignResult(steps, 'max_rounds')
  assert.equal(result.outcome, 'decided')
  assert.equal(result.cost?.costComplete, false)
  assert.equal(result.cost?.abandoned, 1)
  assert.equal(result.cost?.spentCost, 7)
})

test('a finished evaluation-only campaign is evaluated, with its baseline spend', () => {
  const at = (sequence: number, step: JournalStepRecord['step'], payload = {}): JournalStepRecord =>
    ({ campaignId: 'demo', roundNumber: 1, sequence, step, at: '', payload })
  const steps = [
    at(1, 'round_start'),
    at(2, 'cost_start', { unit: 'tokens', stage: 'baseline' }),
    at(3, 'cost_observation', { unit: 'tokens', total: 7, modelCalls: 1, complete: true, stage: 'baseline', spentCost: 7, operation: 2 }),
    at(4, 'evaluate'),
    at(5, 'campaign_stop', { reason: 'evaluation_only' }),
  ]
  const result = campaignResult(steps, 'evaluation_only')
  assert.equal(result.outcome, 'evaluated')
  assert.equal(result.cost?.spentCost, 7)
  assert.equal(result.cost?.costComplete, true)
})
