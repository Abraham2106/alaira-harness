import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarizeCost } from '../../src/evals/cost.ts'
import type { ExecutionKey, ExecutionRecord, Pricing } from '../../src/evals/types.ts'

function key(repetition: number): ExecutionKey {
  return { runId: 'run-1', variantKey: 'variant-1', taskId: 'task-1', taskVersion: '1.0.0', repetition }
}

function record(repetition: number, overrides: Partial<ExecutionRecord> = {}): ExecutionRecord {
  return {
    key: key(repetition), outcome: 'pass', reason: 'checks-passed', failedChecks: [], wallMs: 30_000,
    cost: { unit: 'tokens', total: 300, modelCalls: 1, complete: true },
    usage: { inputTokens: 1_000, outputTokens: 200 }, artifactHash: 'hash', abandonedAttempts: 0,
    ...overrides,
  }
}

function withoutUsage(item: ExecutionRecord): ExecutionRecord {
  return Object.fromEntries(Object.entries(item).filter(([name]) => name !== 'usage')) as ExecutionRecord
}

type JudgeBillingRecord = ExecutionRecord & { readonly judgeBilledUsd?: number, readonly judgeBillingComplete?: boolean }

test('prices all API executions, including failures, per passing execution', () => {
  const records = Array.from({ length: 100 }, (_, index) => record(index + 1, {
    outcome: index < 80 ? 'pass' : 'fail',
  }))
  const planned = records.map(item => item.key)
  const pricing: Pricing = {
    kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  }

  const result = summarizeCost(records, planned, pricing)
  assert.equal(result.unit, 'USD')
  assert.ok(Math.abs(result.total - 0.2) < 1e-12)
  assert.equal(result.completed, 80)
  assert.ok(Math.abs((result.perCompleted ?? 0) - 0.0025) < 1e-12)
  assert.equal(result.complete, true)
  assert.equal(result.basis, 'estimated')
})

test('uses reported USD billed amount instead of the token-rate estimate', () => {
  const item = withoutUsage(record(1, {
    cost: { unit: 'tokens', total: 0, modelCalls: 1, complete: true },
    billedUsd: 0.037,
  }))
  const result = summarizeCost([item], [key(1)], {
    kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  })
  assert.equal(result.total, 0.037)
  assert.equal(result.complete, true)
  assert.equal(result.basis, 'reported')
})

test('keeps API USD totals incomplete when reported billing does not cover incomplete calls', () => {
  const item = withoutUsage(record(1, {
    cost: { unit: 'tokens', total: 100, modelCalls: 2, complete: false },
    billedUsd: 0.037,
  }))
  const result = summarizeCost([item], [key(1)], {
    kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  })
  assert.equal(result.total, 0.037)
  assert.equal(result.complete, false)
  assert.equal(result.perCompleted, null)
  assert.equal(result.basis, 'reported')
})

test('marks API cost incomplete when judge calls are not priced', () => {
  const item = record(1, {
    judgeCost: { unit: 'tokens', total: 40, modelCalls: 2, complete: true },
  })
  const result = summarizeCost([item], [item.key], {
    kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  })
  assert.equal(result.complete, false)
  assert.equal(result.perCompleted, null)
})

test('keeps USD total incomplete when zero judge calls have incomplete token evidence', () => {
  const item = {
    ...record(1), billedUsd: 0.02,
    judgeCost: { unit: 'tokens' as const, total: 0, modelCalls: 0, complete: false },
  } as JudgeBillingRecord
  const result = summarizeCost([item], [item.key], {
    kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  })
  assert.equal(result.total, 0.02)
  assert.equal(result.complete, false)
  assert.equal(result.perCompleted, null)
})

test('adds complete reported USD model and judge billing before computing per-completion cost', () => {
  const item = {
    ...record(1), billedUsd: 0.02,
    judgeCost: { unit: 'tokens' as const, total: 40, modelCalls: 2, complete: true },
    judgeBilledUsd: 0.03, judgeBillingComplete: true,
  } as JudgeBillingRecord
  const result = summarizeCost([item], [item.key], {
    kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  })
  assert.equal(result.total, 0.05)
  assert.equal(result.complete, true)
  assert.equal(result.perCompleted, 0.05)
  assert.equal(result.basis, 'reported')
})

test('preserves partial judge USD total but withholds per-completion cost when judge billing is incomplete', () => {
  const item = {
    ...record(1), billedUsd: 0.02,
    judgeCost: { unit: 'tokens' as const, total: 40, modelCalls: 2, complete: false },
    judgeBilledUsd: 0.01, judgeBillingComplete: false,
  } as JudgeBillingRecord
  const result = summarizeCost([item], [item.key], {
    kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  })
  assert.equal(result.total, 0.03)
  assert.equal(result.complete, false)
  assert.equal(result.perCompleted, null)
})

test('marks reported judge billing plus estimated model billing as mixed', () => {
  const item = {
    ...record(1), judgeCost: { unit: 'tokens' as const, total: 40, modelCalls: 2, complete: true },
    judgeBilledUsd: 0.03, judgeBillingComplete: true,
  } as JudgeBillingRecord
  const result = summarizeCost([item], [item.key], {
    kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  })
  assert.equal(result.total, 0.032)
  assert.equal(result.complete, true)
  assert.equal(result.basis, 'mixed')
})

test('keeps local cost conservative when judge billing is in USD', () => {
  const item = {
    ...record(1), judgeCost: { unit: 'tokens' as const, total: 40, modelCalls: 2, complete: true },
    judgeBilledUsd: 0.03, judgeBillingComplete: true,
  } as JudgeBillingRecord
  const result = summarizeCost([item], [item.key], { kind: 'local' })
  assert.equal(result.unit, 'seconds')
  assert.equal(result.total, 30)
  assert.equal(result.complete, false)
  assert.equal(result.perCompleted, null)
})

test('rejects invalid judge USD amounts and complete billing without a reported amount', () => {
  const pricing: Pricing = {
    kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  }
  for (const judgeBilledUsd of [Number.NaN, -0.01]) {
    const item = {
      ...record(1), judgeCost: { unit: 'tokens' as const, total: 10, modelCalls: 1, complete: true },
      judgeBilledUsd, judgeBillingComplete: false,
    } as JudgeBillingRecord
    assert.throws(() => summarizeCost([item], [item.key], pricing), RangeError)
  }
  const missingReportedAmount = {
    ...record(1), judgeCost: { unit: 'tokens' as const, total: 10, modelCalls: 1, complete: true },
    judgeBillingComplete: true,
  } as JudgeBillingRecord
  assert.throws(() => summarizeCost([missingReportedAmount], [missingReportedAmount.key], pricing), RangeError)
})

test('marks API USD totals as mixed when reported and estimated executions are combined', () => {
  const first = record(1, { billedUsd: 0.04 })
  const second = record(2)
  const result = summarizeCost([first, second], [first.key, second.key], {
    kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  })
  assert.ok(Math.abs(result.total - 0.042) < 1e-12)
  assert.equal(result.basis, 'mixed')
})

test('does not apply USD billed amounts to other API currencies', () => {
  const item = record(1, { billedUsd: 123.45 })
  const result = summarizeCost([item], [item.key], {
    kind: 'api', currency: 'EUR', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  })
  assert.ok(Math.abs(result.total - 0.002) < 1e-12)
  assert.equal('basis' in result, false)
})

test('prices local wall time in currency when supplied', () => {
  const records = Array.from({ length: 10 }, (_, index) => record(index + 1, {
    outcome: index < 6 ? 'pass' : 'fail',
  }))
  const pricing: Pricing = { kind: 'local', currency: 'USD', perHour: 0.36 }

  const result = summarizeCost(records, records.map(item => item.key), pricing)
  assert.equal(result.unit, 'USD')
  assert.ok(Math.abs(result.total - 0.03) < 1e-12)
  assert.equal(result.completed, 6)
  assert.ok(Math.abs((result.perCompleted ?? 0) - 0.005) < 1e-12)
  assert.equal(result.complete, true)
})

test('returns seconds for local cost without an hourly rate', () => {
  const result = summarizeCost([record(1)], [key(1)], { kind: 'local' })
  assert.equal(result.unit, 'seconds')
  assert.equal(result.total, 30)
})

test('ignores valid USD billed amounts for local cost', () => {
  const item = record(1, { billedUsd: 100 })
  const result = summarizeCost([item], [item.key], { kind: 'local', currency: 'USD', perHour: 0.36 })
  assert.equal(result.unit, 'USD')
  assert.ok(Math.abs(result.total - 0.003) < 1e-12)
  assert.equal('basis' in result, false)
})

test('rejects negative and non-finite reported USD amounts', () => {
  const pricing: Pricing = { kind: 'local' }
  for (const billedUsd of [-0.01, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => summarizeCost([record(1, { billedUsd })], [key(1)], pricing), RangeError)
  }
})

test('incomplete evidence nulls the per-completion cost but preserves measured total', () => {
  const api: Pricing = {
    kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  }
  const missingUsageRecord = Object.fromEntries(Object.entries(record(1)).filter(([name]) => name !== 'usage')) as ExecutionRecord
  const scenarios: readonly [readonly ExecutionRecord[], readonly ExecutionKey[]][] = [
    [[record(1, { cost: { unit: 'tokens', total: 100, modelCalls: 1, complete: false } })], [key(1)]],
    [[record(1, { abandonedAttempts: 1 })], [key(1)]],
    [[record(1)], [key(1), key(2)]],
    [[missingUsageRecord], [key(1)]],
  ]

  for (const [records, planned] of scenarios) {
    const result = summarizeCost(records, planned, api)
    assert.equal(result.complete, false)
    assert.equal(result.perCompleted, null)
  }
})

test('zero passes yields null per completion', () => {
  const pricing: Pricing = {
    kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
    asOf: '2026-11-24', source: 'test',
  }
  const result = summarizeCost([record(1, { outcome: 'fail' })], [key(1)], pricing)
  assert.equal(result.completed, 0)
  assert.equal(result.perCompleted, null)
})

test('throws when the accumulated cost is not finite', () => {
  const pricing: Pricing = {
    kind: 'api', currency: 'USD', inputPerMTok: Number.MAX_VALUE, outputPerMTok: Number.MAX_VALUE,
    asOf: '2026-11-24', source: 'test',
  }
  assert.throws(() => summarizeCost([record(1, {
    usage: { inputTokens: 1_000_000, outputTokens: 1_000_000 },
  })], [key(1)], pricing), RangeError)
})

test('freezes the summary object', () => {
  const result = summarizeCost([record(1)], [key(1)], { kind: 'local' })
  assert.equal(Object.isFrozen(result), true)
})
