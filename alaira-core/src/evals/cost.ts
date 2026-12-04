import type { CostSummary, ExecutionKey, ExecutionRecord, Pricing } from './types.ts'

function executionId(key: ExecutionKey): string {
  return JSON.stringify([key.runId, key.variantKey, key.taskId, key.taskVersion, key.repetition])
}

/** Summarize measured execution cost, retaining a lower bound when evidence is incomplete. */
export function summarizeCost(
  records: readonly ExecutionRecord[],
  plannedExecutions: readonly ExecutionKey[],
  pricing: Pricing,
): CostSummary {
  const planned = new Set<string>()
  for (const key of plannedExecutions) {
    const id = executionId(key)
    if (planned.has(id)) throw new RangeError(`Duplicate planned execution: ${id}`)
    planned.add(id)
  }

  const seen = new Set<string>()
  let total = 0
  let completed = 0
  let complete = true
  let usedReportedUsd = false
  let usedEstimatedUsd = false

  for (const record of records) {
    const id = executionId(record.key)
    if (!planned.has(id)) throw new RangeError(`Execution is outside the plan: ${id}`)
    if (seen.has(id)) throw new RangeError(`Duplicate execution record: ${id}`)
    seen.add(id)

    if (record.billedUsd !== undefined && (typeof record.billedUsd !== 'number' || !Number.isFinite(record.billedUsd) || record.billedUsd < 0)) {
      throw new RangeError('Reported USD cost must be finite and non-negative')
    }
    if (record.judgeBilledUsd !== undefined && (!Number.isFinite(record.judgeBilledUsd) || record.judgeBilledUsd < 0 ||
      !record.judgeCost || record.judgeCost.modelCalls === 0)) throw new RangeError('Invalid reported judge USD cost')
    if (record.judgeBillingComplete === true && (record.judgeCost?.modelCalls ?? 0) > 0 && record.judgeBilledUsd === undefined) {
      throw new RangeError('Complete judge billing is missing its amount')
    }

    if (record.outcome === 'pass') completed++
    if (!record.cost.complete || record.abandonedAttempts > 0 || (record.judgeCost && !record.judgeCost.complete)) {
      complete = false
    }

    switch (pricing.kind) {
      case 'api':
        if (pricing.currency === 'USD' && record.billedUsd !== undefined) {
          total += record.billedUsd
          usedReportedUsd = true
        } else {
          if (record.usage === undefined) {
            complete = false
            break
          }
          total += record.usage.inputTokens / 1_000_000 * pricing.inputPerMTok
            + record.usage.outputTokens / 1_000_000 * pricing.outputPerMTok
          if (pricing.currency === 'USD') usedEstimatedUsd = true
        }
        break
      case 'local':
        total += pricing.perHour === undefined
          ? record.wallMs / 1_000
          : record.wallMs / 3_600_000 * pricing.perHour
        break
    }

    if (record.judgeCost && record.judgeCost.modelCalls > 0) {
      if (pricing.kind === 'api' && pricing.currency === 'USD' && record.judgeBilledUsd !== undefined) {
        total += record.judgeBilledUsd
        usedReportedUsd = true
      }
      if (pricing.kind !== 'api' || pricing.currency !== 'USD' || !record.judgeCost.complete ||
        record.judgeBilledUsd === undefined || record.judgeBillingComplete !== true) complete = false
    }

    if (!Number.isFinite(total)) throw new RangeError('Cost total is not finite')
  }

  if (seen.size !== planned.size) complete = false

  const unit = pricing.currency ?? 'seconds'
  const basis = pricing.kind === 'api' && pricing.currency === 'USD'
    ? usedReportedUsd && usedEstimatedUsd ? 'mixed' : usedReportedUsd ? 'reported' : usedEstimatedUsd ? 'estimated' : undefined
    : undefined
  return Object.freeze({
    unit,
    total,
    completed,
    perCompleted: complete && completed > 0 ? total / completed : null,
    complete,
    ...(basis === undefined ? {} : { basis }),
  })
}
