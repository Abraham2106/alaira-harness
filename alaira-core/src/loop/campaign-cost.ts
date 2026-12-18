/** Replay a verified campaign snapshot without trusting an aggregate or reusing a spent operation. */
import type { JournalStepRecord } from '../stores/journal-store.ts'
import { isCompleteModelTokenCost, type ModelTokenCost } from '../tasks/model-token-cost.ts'

export type CampaignCostStage = 'baseline' | 'proposer' | 'candidate' | 'merge'

const natural = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const stageIsRecognized = (value: unknown): value is CampaignCostStage =>
  value === 'baseline' || value === 'proposer' || value === 'candidate' || value === 'merge'

/**
 * A campaign starts and settles at most one operation at a time; an interruption is terminal.
 *
 * A process killed during an operation leaves its reservation open at the end of the journal: it is returned as `open`
 * (and the cost is not settled) so the resuming process can close it with an abandoned receipt. An abandoned receipt
 * (`abandoned: true`, zero tokens, incomplete) records that the operation's spend is unknown and is counted in
 * `abandoned`. It leaves the cost `settled`, so a campaign without a budget may continue, but never `costComplete`:
 * `spentCost` is then a lower bound, and a configured budget refuses to continue on it.
 */
export function replayCampaignCost(steps: readonly JournalStepRecord[]): {
  spentCost: number
  /** Every operation is closed and every receipt carries complete usage, an abandoned receipt aside. */
  settled: boolean
  /** Settled with no abandoned operation: `spentCost` is the exact spend rather than a lower bound. */
  costComplete: boolean
  interrupted: boolean
  open?: JournalStepRecord
  abandoned: number
} {
  let spentCost = 0, costComplete = true, interrupted = false, unpricedWork = false, abandoned = 0
  let pending: JournalStepRecord | undefined
  let availableEvaluation: JournalStepRecord | undefined
  let meteredBaselineRound: number | undefined
  for (const row of steps) {
    if (row.step === 'cost_start') {
      if (pending !== undefined || interrupted || !costComplete || !natural(row.sequence) || row.sequence === 0
        || row.payload.unit !== 'tokens' || !stageIsRecognized(row.payload.stage)) {
        throw new Error('campaign-cost-invalid: invalid or overlapping token reservation')
      }
      pending = row
      availableEvaluation = undefined
      if (row.payload.stage === 'baseline') meteredBaselineRound = undefined
    } else if (row.step === 'cost_observation' || row.step === 'evaluation_interrupted') {
      const { unit, total, modelCalls, complete, operation, stage, spentCost: recorded, uncombinedTotal } = row.payload
      if (pending === undefined || row.sequence <= pending.sequence || operation !== pending.sequence
        || row.roundNumber !== pending.roundNumber || stage !== pending.payload.stage
        || row.step === 'evaluation_interrupted' && stage === 'proposer'
        || unit !== 'tokens' || !natural(total) || !natural(modelCalls) || typeof complete !== 'boolean'
        || complete && !isCompleteModelTokenCost({ unit, total, modelCalls, complete })) {
        throw new Error('campaign-cost-invalid: receipt does not match an open token reservation')
      }
      if (uncombinedTotal !== undefined && (!natural(uncombinedTotal) || total !== 0 || complete
        || Number.isSafeInteger(spentCost + uncombinedTotal))) {
        throw new Error('campaign-cost-invalid: invalid uncombined token observation')
      }
      const accumulated = spentCost + total
      // Some older receipts need the cumulative value derived, never trusted.
      if (!natural(accumulated) || recorded !== undefined && recorded !== accumulated) {
        throw new Error('campaign-cost-invalid: cumulative tokens differ from the observations')
      }
      if (row.payload.abandoned !== undefined) {
        if (row.payload.abandoned !== true || row.step !== 'cost_observation' || total !== 0 || modelCalls !== 0 || complete
          || uncombinedTotal !== undefined) {
          throw new Error('campaign-cost-invalid: invalid abandoned receipt')
        }
        abandoned++
        pending = undefined
        continue
      }
      spentCost = accumulated
      costComplete &&= complete
      interrupted ||= row.step === 'evaluation_interrupted'
      if (row.step === 'cost_observation' && stage !== 'proposer') availableEvaluation = row
      pending = undefined
    } else if (row.step === 'evaluate' || row.step === 'candidate_evaluate' || row.step === 'merge_evaluate') {
      const stage = row.step === 'evaluate' ? 'baseline' : row.step === 'candidate_evaluate' ? 'candidate' : 'merge'
      if (availableEvaluation?.payload.stage !== stage || availableEvaluation.roundNumber !== row.roundNumber) unpricedWork = true
      else if (stage === 'baseline') meteredBaselineRound = row.roundNumber
      availableEvaluation = undefined
    } else if (row.step === 'propose') {
      if (meteredBaselineRound !== row.roundNumber) unpricedWork = true
    } else if (row.step === 'promotion_intent' && pending !== undefined) {
      throw new Error('campaign-cost-invalid: promotion was prepared while a token operation was open')
    }
  }
  const open = pending !== undefined && steps.at(-1) === pending ? pending : undefined
  const settled = costComplete && pending === undefined && !unpricedWork
  return { spentCost, settled, costComplete: settled && abandoned === 0, interrupted,
    ...(open === undefined ? {} : { open }), abandoned }
}

/** Preserve known nonnegative components, and retain an individually observed overflow separately. */
export function settleCampaignCost(spent: number, raw: ModelTokenCost): {
  cost: ModelTokenCost
  spentCost: number
  uncombinedTotal?: number
} {
  const tokens = raw.unit === 'tokens' && natural(raw.total) ? raw.total : 0
  const validCalls = raw.unit === 'tokens' && natural(raw.modelCalls)
  const combined = natural(spent + tokens)
  return {
    spentCost: combined ? spent + tokens : spent,
    cost: { unit: 'tokens', total: combined ? tokens : 0, modelCalls: validCalls ? raw.modelCalls : 0,
      complete: combined && isCompleteModelTokenCost(raw) },
    ...(combined ? {} : { uncombinedTotal: tokens }),
  }
}

/** Subtract the previous cumulative reading; a reset makes the delta unknown, not negative. */
export function proposerSpendDelta(cumulative: ModelTokenCost, previousTotal: number, previousCalls: number): ModelTokenCost {
  return {
    unit: cumulative.unit,
    total: natural(cumulative.total) && cumulative.total >= previousTotal ? cumulative.total - previousTotal : Number.NaN,
    modelCalls: natural(cumulative.modelCalls) && cumulative.modelCalls >= previousCalls ? cumulative.modelCalls - previousCalls : Number.NaN,
    complete: cumulative.complete,
  }
}

/** One settled task observation, as the evidence store keeps it. Structural so callers need no store types. */
export interface EfficiencyRow {
  readonly partition: string
  readonly taskId: string
  readonly status: string | null
  readonly cost: { readonly total: number, readonly complete: boolean } | null
}

/** Report-only efficiency of one partition. `tokensPerSolved` is null when `solved` is 0. */
export interface PartitionEfficiency {
  /** Denominators: observations summed (`tokens`), observations with status pass (`solved`), observations (`total`). */
  readonly tokens: number
  readonly solved: number
  readonly total: number
  readonly tokensPerSolved: number | null
  /** True when any observation lacked complete cost: `tokens` and `tokensPerSolved` are then lower bounds. */
  readonly tokensLowerBound: boolean
}

/** The family a task id belongs to by naming convention (`am-sum-03-ingest` is `am-sum`), or null when it has no number. */
export function taskFamily(taskId: string): string | null {
  return /^(.+?)-\d{2,}(?:-|$)/.exec(taskId)?.[1] ?? null
}

export function partitionEfficiency(rows: readonly EfficiencyRow[]): PartitionEfficiency {
  let tokens = 0, solved = 0, tokensLowerBound = false
  for (const row of rows) {
    if (row.status === 'pass') solved++
    if (row.cost === null || !natural(row.cost.total)) tokensLowerBound = true
    else {
      tokens += row.cost.total
      tokensLowerBound ||= !row.cost.complete
    }
  }
  return { tokens, solved, total: rows.length, tokensPerSolved: solved === 0 ? null : tokens / solved, tokensLowerBound }
}

/** Efficiency by partition name, and pass counts by task family within each partition. */
export function evaluationEfficiency(rows: readonly EfficiencyRow[]): {
  partitions: Record<string, PartitionEfficiency>
  families: Record<string, Record<string, { passed: number, total: number }>>
} {
  const byPartition = new Map<string, EfficiencyRow[]>()
  const families: Record<string, Record<string, { passed: number, total: number }>> = {}
  for (const row of rows) {
    let list = byPartition.get(row.partition)
    if (list === undefined) byPartition.set(row.partition, list = [])
    list.push(row)
    const cell = ((families[taskFamily(row.taskId) ?? 'unknown'] ??= {})[row.partition] ??= { passed: 0, total: 0 })
    cell.total++
    if (row.status === 'pass') cell.passed++
  }
  const partitions: Record<string, PartitionEfficiency> = {}
  for (const [name, list] of byPartition) partitions[name] = partitionEfficiency(list)
  return { partitions, families }
}
