import type { ExecutionRecord, ProductCase, ProductSuite } from '../../src/evals/types.ts'
import type { JudgePort, JudgeReply } from '../../src/evals/ports.ts'
import { hashValue } from '../../src/tasks/canonical.ts'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import { judgeWithRetry, resolveJudgements } from '../../src/evals/judging.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const fixture: ProductCase = {
  meta: {
    format: 'alaira-product-case', formatVersion: 1, taskId: 'judged-fixture', taskVersion: '1.0.0',
    family: 'F7', category: 'typical', split: 'dev', critical: false, smoke: false, groupId: 'judge',
    origin: 'authored', status: 'draft', author: 'agent:test', judge: { rubricId: 'fixture', pointer: '/answer' },
  },
  task: parseTaskManifest({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'judged-fixture', version: '1.0.0',
    title: 'Extract only the risk', modality: 'text',
    input: { instructions: 'Name the risk', fixtures: { 'source.txt': 'A permit blocks work.' } },
    verifier: { kind: 'json-subset', expected: { reference: 'AC-17' } }, requires: ['text'],
  }, 'synthetic-judge-flow'),
}
const suite: ProductSuite = {
  cases: [fixture], rubrics: [{ id: 'fixture', version: 1, text: 'Identify the stated risk.' }],
  suiteHash: 'a'.repeat(64), policyHash: 'b'.repeat(64),
  policy: { version: 1, status: 'draft', total: { floor: 0.8, mode: 'point' }, repetitions: 1,
    families: [], maxUnknownRate: 0, smokeMinPassed: 1 },
}
const metered = { unit: 'tokens' as const, total: 12, modelCalls: 1, complete: true }
const artifact = { text: '{"reference":"AC-17","answer":"Permit unavailable."}' }

type JudgeBillingRecord = ExecutionRecord & { readonly judgeBilledUsd?: number, readonly judgeBillingComplete?: boolean }

function billedReply(value: object): JudgeReply {
  return value as unknown as JudgeReply
}
const pending: ExecutionRecord = {
  key: { runId: 'segmented', variantKey: 'host', taskId: 'judged-fixture', taskVersion: '1.0.0', repetition: 1 },
  reason: 'judge-pending', outcome: 'unknown', cost: metered, failedChecks: [], wallMs: 40,
  artifactHash: hashValue(artifact), abandonedAttempts: 0,
}

test('judges the pointed answer with source and rubric only and records judge usage separately', async () => {
  const settled: ExecutionRecord[] = []
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge(request) {
      assert.deepEqual(request, { answer: 'Permit unavailable.', rubric: 'Identify the stated risk.',
        input: 'Name the risk\n\nsource.txt\nA permit blocks work.', field: '/answer' })
      return { status: 'ok', verdict: { verdict: 'correct', explanation: 'Matched source evidence.' }, cost: metered }
    },
  }
  const deps = {
    judge, signal: new AbortController().signal,
    artifacts: { put() {}, get: () => artifact },
    store: { resolveJudgement(record: ExecutionRecord) { settled.push(record) } },
  }
  assert.equal(await resolveJudgements(deps, suite, [fixture], [pending]), 1)
  assert.equal(settled[0]?.outcome, 'pass')
  assert.equal(settled[0]?.reason, 'judge-correct')
  assert.deepEqual(settled[0]?.cost, metered)
  assert.deepEqual(settled[0]?.judgeCost, metered)
  assert.equal(await resolveJudgements(deps, suite, [fixture], settled), 0)
})

test('omits the field scope for a non-pointer judge answer', async () => {
  const unscoped: ProductCase = { ...fixture, meta: { ...fixture.meta, judge: { rubricId: 'fixture' } } }
  let captured: unknown
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge(request) {
      captured = request
      return { status: 'ok', verdict: { verdict: 'correct', explanation: 'Matched source evidence.' }, cost: metered }
    },
  }
  await resolveJudgements({
    judge, signal: new AbortController().signal,
    artifacts: { put() {}, get: () => ({ text: 'A permit blocks work.' }) },
    store: { resolveJudgement() {} },
  }, suite, [unscoped], [pending])
  assert.deepEqual(captured, {
    answer: 'A permit blocks work.', rubric: 'Identify the stated risk.',
    input: 'Name the risk\n\nsource.txt\nA permit blocks work.',
  })
})

test('retries one failed verdict, counts both calls, and preserves the explicit unknown', async () => {
  let calls = 0
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      calls++
      return calls === 1 ? { status: 'failed', reason: 'truncated', cost: metered } :
        { status: 'ok', verdict: { verdict: 'unknown', explanation: 'Ambiguous source.' }, cost: metered }
    },
  }
  const result = await judgeWithRetry(judge, { answer: 'a', rubric: 'b', input: 'c' }, new AbortController().signal)
  assert.equal(result.status, 'ok')
  if (result.status === 'ok') assert.equal(result.verdict.verdict, 'unknown')
  assert.deepEqual(result.cost, { ...metered, total: 24, modelCalls: 2 })
})

test('sums USD billing and token usage across a failed attempt and successful retry', async () => {
  let calls = 0
  const settled: ExecutionRecord[] = []
  const firstCost = { unit: 'tokens' as const, total: 11, modelCalls: 1, complete: true }
  const secondCost = { unit: 'tokens' as const, total: 13, modelCalls: 1, complete: true }
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      calls++
      return calls === 1
        ? billedReply({ status: 'failed', reason: 'truncated', cost: firstCost, billedUsd: 0.02, billingComplete: true })
        : billedReply({ status: 'ok', verdict: { verdict: 'correct', explanation: 'Matched source evidence.' },
          cost: secondCost, billedUsd: 0.03, billingComplete: true })
    },
  }
  await resolveJudgements({
    judge, signal: new AbortController().signal,
    artifacts: { put() {}, get: () => artifact },
    store: { resolveJudgement(record: ExecutionRecord) { settled.push(record) } },
  }, suite, [fixture], [pending])

  const result = settled[0] as JudgeBillingRecord | undefined
  assert.equal(calls, 2)
  assert.deepEqual(result?.judgeCost, { unit: 'tokens', total: 24, modelCalls: 2, complete: true })
  assert.equal(result?.judgeBilledUsd, 0.05)
  assert.equal(result?.judgeBillingComplete, true)
})

test('retains partial USD billing from the first attempt when retry has no billed amount', async () => {
  let calls = 0
  const settled: ExecutionRecord[] = []
  const firstCost = { unit: 'tokens' as const, total: 11, modelCalls: 1, complete: true }
  const secondCost = { unit: 'tokens' as const, total: 13, modelCalls: 1, complete: true }
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      calls++
      return calls === 1
        ? billedReply({ status: 'failed', reason: 'truncated', cost: firstCost, billedUsd: 0.02, billingComplete: true })
        : billedReply({ status: 'ok', verdict: { verdict: 'correct', explanation: 'Matched source evidence.' }, cost: secondCost })
    },
  }
  await resolveJudgements({
    judge, signal: new AbortController().signal,
    artifacts: { put() {}, get: () => artifact },
    store: { resolveJudgement(record: ExecutionRecord) { settled.push(record) } },
  }, suite, [fixture], [pending])

  const result = settled[0] as JudgeBillingRecord | undefined
  assert.equal(calls, 2)
  assert.deepEqual(result?.judgeCost, { unit: 'tokens', total: 24, modelCalls: 2, complete: true })
  assert.equal(result?.judgeBilledUsd, 0.02)
  assert.equal(result?.judgeBillingComplete, false)
})

test('treats a zero-call failed attempt as billed complete when its successful retry is reported', async () => {
  let calls = 0
  const settled: ExecutionRecord[] = []
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      if (++calls === 1) return billedReply({
        status: 'failed', reason: 'truncated',
        cost: { unit: 'tokens', total: 0, modelCalls: 0, complete: true },
      })
      return billedReply({
        status: 'ok', verdict: { verdict: 'correct', explanation: 'Matched source evidence.' },
        cost: { unit: 'tokens', total: 13, modelCalls: 1, complete: true },
        billedUsd: 0.03, billingComplete: true,
      })
    },
  }
  await resolveJudgements({
    judge, signal: new AbortController().signal,
    artifacts: { put() {}, get: () => artifact },
    store: { resolveJudgement(record: ExecutionRecord) { settled.push(record) } },
  }, suite, [fixture], [pending])

  const result = settled[0] as JudgeBillingRecord | undefined
  assert.equal(calls, 2)
  assert.deepEqual(result?.judgeCost, { unit: 'tokens', total: 13, modelCalls: 1, complete: true })
  assert.equal(result?.judgeBilledUsd, 0.03)
  assert.equal(result?.judgeBillingComplete, true)
})

test('a zero-call but incomplete failed attempt prevents complete billing after a reported retry', async () => {
  let calls = 0
  const settled: ExecutionRecord[] = []
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      if (++calls === 1) return billedReply({
        status: 'failed', reason: 'truncated',
        cost: { unit: 'tokens', total: 0, modelCalls: 0, complete: false }, billingComplete: false,
      })
      return billedReply({
        status: 'ok', verdict: { verdict: 'correct', explanation: 'Matched source evidence.' },
        cost: { unit: 'tokens', total: 13, modelCalls: 1, complete: true },
        billedUsd: 0.03, billingComplete: true,
      })
    },
  }
  await resolveJudgements({
    judge, signal: new AbortController().signal,
    artifacts: { put() {}, get: () => artifact },
    store: { resolveJudgement(record: ExecutionRecord) { settled.push(record) } },
  }, suite, [fixture], [pending])

  const result = settled[0] as JudgeBillingRecord | undefined
  assert.equal(calls, 2)
  assert.equal(result?.judgeBilledUsd, 0.03)
  assert.equal(result?.judgeBillingComplete, false)
})

test('does not mark billing complete when a zero-call failed reply explicitly reports incomplete billing', async () => {
  let calls = 0
  const settled: ExecutionRecord[] = []
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      if (++calls === 1) return billedReply({
        status: 'failed', reason: 'truncated',
        cost: { unit: 'tokens', total: 0, modelCalls: 0, complete: true }, billingComplete: false,
      })
      return billedReply({
        status: 'ok', verdict: { verdict: 'correct', explanation: 'Matched source evidence.' },
        cost: { unit: 'tokens', total: 13, modelCalls: 1, complete: true },
        billedUsd: 0.03, billingComplete: true,
      })
    },
  }
  await resolveJudgements({
    judge, signal: new AbortController().signal,
    artifacts: { put() {}, get: () => artifact },
    store: { resolveJudgement(record: ExecutionRecord) { settled.push(record) } },
  }, suite, [fixture], [pending])

  const result = settled[0] as JudgeBillingRecord | undefined
  assert.equal(calls, 2)
  assert.equal(result?.judgeBilledUsd, 0.03)
  assert.equal(result?.judgeBillingComplete, false)
})

test('persists known USD billing when the first judge call aborts and propagates signal.reason', async () => {
  const controller = new AbortController()
  const reason = new Error('cancelled after billed judge call')
  const settled: ExecutionRecord[] = []
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      controller.abort(reason)
      throw Object.assign(new Error('aborted after provider call'), { cost: metered, billedUsd: 0.02, billingComplete: true })
    },
  }
  await assert.rejects(resolveJudgements({
    judge, signal: controller.signal,
    artifacts: { put() {}, get: () => artifact },
    store: { resolveJudgement(record: ExecutionRecord) { settled.push(record) } },
  }, suite, [fixture], [pending]), error => error === reason)

  const result = settled[0] as JudgeBillingRecord | undefined
  assert.equal(settled.length, 1)
  assert.equal(settled[0]?.outcome, 'infra_error')
  assert.deepEqual(result?.judgeCost, { ...metered, complete: false })
  assert.equal(result?.judgeBilledUsd, 0.02)
  assert.equal(result?.judgeBillingComplete, false)
})

test('preserves both USD and token costs when the billed retry aborts and propagates signal.reason', async () => {
  let calls = 0
  const controller = new AbortController()
  const reason = new Error('cancelled during billed retry')
  const settled: ExecutionRecord[] = []
  const firstCost = { unit: 'tokens' as const, total: 11, modelCalls: 1, complete: true }
  const retryCost = { unit: 'tokens' as const, total: 13, modelCalls: 1, complete: true }
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      if (++calls === 1) return billedReply({
        status: 'failed', reason: 'truncated', cost: firstCost, billedUsd: 0.02, billingComplete: true,
      })
      controller.abort(reason)
      throw Object.assign(new Error('aborted after retry provider call'), {
        cost: retryCost, billedUsd: 0.03, billingComplete: true,
      })
    },
  }
  await assert.rejects(resolveJudgements({
    judge, signal: controller.signal,
    artifacts: { put() {}, get: () => artifact },
    store: { resolveJudgement(record: ExecutionRecord) { settled.push(record) } },
  }, suite, [fixture], [pending]), error => error === reason)

  const result = settled[0] as JudgeBillingRecord | undefined
  assert.equal(calls, 2)
  assert.equal(settled.length, 1)
  assert.equal(settled[0]?.outcome, 'infra_error')
  assert.deepEqual(result?.judgeCost, { unit: 'tokens', total: 24, modelCalls: 2, complete: false })
  assert.equal(result?.judgeBilledUsd, 0.05)
  assert.equal(result?.judgeBillingComplete, false)
})

test('propagates invalid USD from a cost-bearing judge error while persisting only incomplete token cost', async () => {
  let calls = 0
  const expected = Object.assign(new Error('invalid billed USD from judge'), {
    cost: metered, billedUsd: Number.NaN,
  })
  const settled: ExecutionRecord[] = []
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      calls++
      throw expected
    },
  }
  await assert.rejects(resolveJudgements({
    judge, signal: new AbortController().signal,
    artifacts: { put() {}, get: () => artifact },
    store: { resolveJudgement(record: ExecutionRecord) { settled.push(record) } },
  }, suite, [fixture], [pending]), error => error === expected)

  const result = settled[0] as JudgeBillingRecord | undefined
  assert.equal(calls, 1)
  assert.equal(settled[0]?.reason, 'judge-failed')
  assert.deepEqual(result?.judgeCost, { ...metered, complete: false })
  assert.equal(Object.hasOwn(result ?? {}, 'judgeBilledUsd'), false)
  assert.equal(result?.judgeBillingComplete, false)
})

test('preserves known USD billing as incomplete when a TypeError retry propagates', async () => {
  let calls = 0
  const settled: ExecutionRecord[] = []
  const expected = new TypeError('invalid second judge response')
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      if (++calls === 1) return billedReply({
        status: 'failed', reason: 'truncated', cost: metered, billedUsd: 0.02, billingComplete: true,
      })
      throw expected
    },
  }
  await assert.rejects(resolveJudgements({
    judge, signal: new AbortController().signal,
    artifacts: { put() {}, get: () => artifact },
    store: { resolveJudgement(record: ExecutionRecord) { settled.push(record) } },
  }, suite, [fixture], [pending]), error => error === expected)

  const result = settled[0] as JudgeBillingRecord | undefined
  assert.equal(calls, 2)
  assert.equal(settled[0]?.outcome, 'infra_error')
  assert.deepEqual(result?.judgeCost, { ...metered, complete: false })
  assert.equal(result?.judgeBilledUsd, 0.02)
  assert.equal(result?.judgeBillingComplete, false)
})

test('a thrown retry with valid cost becomes a transport failure and combines both costs', async () => {
  let calls = 0
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      if (++calls === 1) return { status: 'failed', reason: 'truncated', cost: metered }
      throw Object.assign(new Error('transport failed after request'), { cost: metered })
    },
  }
  const result = await judgeWithRetry(judge, { answer: 'a', rubric: 'b', input: 'c' }, new AbortController().signal)
  assert.equal(result.status, 'failed')
  if (result.status === 'failed') assert.equal(result.reason, 'transport')
  assert.deepEqual(result.cost, { ...metered, total: 24, modelCalls: 2 })
})

test('an unexpected thrown error without cost is rethrown', async () => {
  const expected = new TypeError('invalid judge response')
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() { throw expected },
  }
  await assert.rejects(
    judgeWithRetry(judge, { answer: 'a', rubric: 'b', input: 'c' }, new AbortController().signal),
    error => error === expected,
  )
})

test('an abort rethrows its reason', async () => {
  const controller = new AbortController()
  const reason = new Error('cancelled by caller')
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      controller.abort(reason)
      throw new TypeError('aborted')
    },
  }
  await assert.rejects(
    judgeWithRetry(judge, { answer: 'a', rubric: 'b', input: 'c' }, controller.signal),
    error => error === reason,
  )
})

test('an unexpected retry error persists the known first-attempt judge cost as incomplete', async () => {
  let calls = 0
  const expected = new TypeError('invalid judge response')
  const settled: ExecutionRecord[] = []
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      if (++calls === 1) return { status: 'failed', reason: 'truncated', cost: metered }
      throw expected
    },
  }
  await assert.rejects(resolveJudgements({
    judge, signal: new AbortController().signal,
    artifacts: { put() {}, get: () => artifact },
    store: { resolveJudgement(record: ExecutionRecord) { settled.push(record) } },
  }, suite, [fixture], [pending]), error => error === expected)
  assert.equal(settled.length, 1)
  assert.equal(settled[0]?.outcome, 'infra_error')
  assert.equal(settled[0]?.reason, 'judge-failed')
  assert.deepEqual(settled[0]?.judgeCost, { ...metered, complete: false })
})

test('an abort after a metered verdict persists known judge cost as incomplete', async () => {
  const controller = new AbortController()
  const reason = new Error('cancelled after judge response')
  const settled: ExecutionRecord[] = []
  const judge: JudgePort = {
    identity: 'local/another-model', fingerprint: () => 'fixture',
    async judge() {
      controller.abort(reason)
      return { status: 'ok', verdict: { verdict: 'correct', explanation: 'Matched source evidence.' }, cost: metered }
    },
  }
  await assert.rejects(resolveJudgements({
    judge, signal: controller.signal,
    artifacts: { put() {}, get: () => artifact },
    store: { resolveJudgement(record: ExecutionRecord) { settled.push(record) } },
  }, suite, [fixture], [pending]), error => error === reason)
  assert.equal(settled.length, 1)
  assert.equal(settled[0]?.outcome, 'infra_error')
  assert.equal(settled[0]?.reason, 'judge-failed')
  assert.deepEqual(settled[0]?.judgeCost, { ...metered, complete: false })
})

test('a missing JSON target fails directly without invoking the judge', async () => {
  const settled: ExecutionRecord[] = []
  const num = await resolveJudgements({
    judge: { identity: 'local/other', fingerprint: () => 'fixture',
      async judge() { throw new Error('Judge must not be called') } },
    signal: new AbortController().signal,
    artifacts: { put() {}, get: () => ({ text: '{"answer":null}' }) },
    store: { resolveJudgement(record) { settled.push(record) } },
  }, suite, [fixture], [pending])
  assert.equal(num, 1)
  assert.equal(settled[0]?.reason, 'judge-target-missing')
  assert.equal(settled[0]?.outcome, 'fail')
})
