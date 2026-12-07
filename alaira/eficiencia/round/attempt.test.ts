import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toAttempt, type AttemptFacts } from './attempt.ts'

const key = { task: 't', arm: 'base' as const, attempt: 1 }
const value = { status: 'pass' as const, usage: { inputTokens: 90, outputTokens: 10 }, cost: { unit: 'tokens' as const, total: 100, modelCalls: 1, complete: true },
  policyAudit: { state: 'complete', violations: 0 } }
const egress = { forwarded: 1, blocked: 0, rateLimit: null, timing: { gapWaitMs: 1, providerMs: 5, requests: 1 } }
const facts = (over: Partial<AttemptFacts>): AttemptFacts => ({ key, result: { status: 'fulfilled', value }, egress,
  wallMs: 10, deadlineMs: 600_000, observation: null, ...over })

test('a fulfilled evaluation with clean egress is ok and keeps its measurements', () => {
  const { receipt, signal } = toAttempt(facts({}))
  assert.equal(signal, 'ok')
  assert.deepEqual([receipt.status, receipt.cost?.total], ['pass', 100])
  assert.deepEqual(receipt.timing, { gapWaitMs: 1, providerMs: 5 })
})

test('an egress refusal voids the attempt even if the evaluation finished', () => {
  const { receipt, signal } = toAttempt(facts({ egress: { ...egress, blocked: 1 } }))
  assert.deepEqual([signal, receipt.status, receipt.category], ['egress-blocked', 'infra', 'egress-blocked'])
})

test('provider 429s map to daily or transient pauses', () => {
  const rejected = { status: 'rejected' as const, reason: new Error('turn did not complete') }
  assert.equal(toAttempt(facts({ result: rejected, egress: { ...egress, rateLimit: 'daily' } })).signal, 'rate-limit-daily')
  assert.equal(toAttempt(facts({ result: rejected, egress: { ...egress, rateLimit: 'transient' } })).signal, 'rate-limit-transient')
})

test('other rejections are infrastructure, classified as timeout near the deadline', () => {
  const rejected = { status: 'rejected' as const, reason: new Error('x') }
  assert.equal(toAttempt(facts({ result: rejected, wallMs: 599_500 })).receipt.category, 'timeout')
  assert.deepEqual([toAttempt(facts({ result: rejected })).signal, toAttempt(facts({ result: rejected })).receipt.category], ['infra', 'evaluation-error'])
})
