/** Persisted sealed evidence must agree with its execution observations before a host decision. */
import { expect, it } from '../harness.ts'
import { parseSealedCheckpointFailureReceipt, parseSealedCheckpointReceipt } from '../../src/tasks/sealed-receipt.ts'
import type { SealedCheckpointResult } from '../../src/tasks/sealed-runner.ts'

const sha = 'a'.repeat(64)
const result: SealedCheckpointResult = {
  checkpointId: 'baseline', taskRefDigest: sha, profileDigest: sha, driverVersion: '1', driverFingerprint: sha,
  cost: { unit: 'tokens', total: 10, modelCalls: 2, complete: true },
  metrics: { meanP: 0.5, cost: 5, violations: 0 },
  executions: { required: 2, completed: 2, withinLimits: 2, errorOrUnsupported: 0 },
  comparison: { planDigest: sha, modelDigest: sha, nativeModelIdentity: { source: 'requested-only' }, evaluatorDigest: sha },
  outcomes: [{ repetition: 1, status: 'pass', score: 1 }, { repetition: 2, status: 'fail', score: 0 }],
}

it('decodes a completed content-free receipt without changing its observations', () => {
  expect(parseSealedCheckpointReceipt(JSON.stringify({ status: 'completed', result }))).toEqual(result)
})

it('marks a historical receipt without native readback as requested-only', () => {
  const { nativeModelIdentity: _nativeModelIdentity, ...historicalComparison } = result.comparison
  const historical = { ...result, comparison: historicalComparison }
  expect(parseSealedCheckpointReceipt(JSON.stringify({ status: 'completed', result: historical })).comparison.nativeModelIdentity)
    .toEqual({ source: 'requested-only' })
})

it('decodes partial sealed failure observations without making them gate results', () => {
  const failure = {
    checkpointId: 'baseline', taskRefDigest: sha, profileDigest: sha,
    cost: { unit: 'tokens', total: 14, modelCalls: 3, complete: false },
    executions: { required: 2, completed: 1, withinLimits: 1, errorOrUnsupported: 1 },
    comparison: result.comparison, driverVersion: '1', driverFingerprint: sha,
    outcomes: [
      { repetition: 1, status: 'pass', score: 1 },
      { repetition: 2, status: 'error', score: 0 },
    ],
    failureCode: 'EVALUATION_FAILED', interruptedAt: 2,
  } as const
  expect(parseSealedCheckpointFailureReceipt(JSON.stringify({ status: 'failed', failure }))).toEqual(failure)
})

it.each([
  { status: 'failed', cost: result.cost },
  { status: 'completed', result: { ...result, metrics: { ...result.metrics, meanP: 1 } } },
  { status: 'completed', result: { ...result, cost: { ...result.cost, unit: 'milliseconds' } } },
  { status: 'completed', result: { ...result, outcomes: undefined } },
  { status: 'completed', result: { ...result, outcomes: [{ repetition: 2, status: 'pass', score: 1 }] } },
  { status: 'completed', result: { ...result, executions: { ...result.executions, required: 1 } } },
  { status: 'completed', result: { ...result, taskText: 'Do not retain task content' } },
])('refuses incomplete, inconsistent or content-bearing stored evidence %#', (receipt) => {
  expect(() => parseSealedCheckpointReceipt(JSON.stringify(receipt))).toThrow()
})

it.each([
  { ...result, failureCode: 'UNEXPECTED', interruptedAt: 2 },
  { ...result, failureCode: 'EVALUATION_FAILED', interruptedAt: 2, taskText: 'private task body' },
  { ...result, failureCode: 'EVALUATION_FAILED', interruptedAt: 2,
    executions: { required: 2, completed: 0, withinLimits: 0, errorOrUnsupported: 0 } },
])('refuses malformed or content-bearing failure receipts %#', (failure) => {
  expect(() => parseSealedCheckpointFailureReceipt(JSON.stringify({ status: 'failed', failure }))).toThrow()
})

it('rejects historical claims of complete positive tokens without calls but retains declared lower bounds', () => {
  const impossible = { ...result, cost: { ...result.cost, modelCalls:0 } }
  expect(() => parseSealedCheckpointReceipt(JSON.stringify({status:'completed',result:impossible}))).toThrow()
  const lowerBound = { ...impossible, cost: { ...impossible.cost,complete:false } }
  expect(parseSealedCheckpointReceipt(JSON.stringify({status:'completed',result:lowerBound})).cost).toEqual(lowerBound.cost)
  const { metrics:_metrics, ...withoutMetrics } = impossible
  const failure = { ...withoutMetrics,failureCode:'EVALUATION_FAILED' }
  expect(() => parseSealedCheckpointFailureReceipt(JSON.stringify({status:'failed',failure}))).toThrow()
})
