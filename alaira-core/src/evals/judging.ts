import { deepFreeze } from '../util.ts'
import { isCostBearingError } from '../tasks/ports.ts'
import type { ModelTokenCost } from '../tasks/ports.ts'
import { readPointer } from './pointer.ts'
import type { ArtifactStore, EvalRunStore, JudgePort, JudgeReply, JudgeRequest } from './ports.ts'
import type { ExecutionRecord, ProductCase, ProductSuite } from './types.ts'

export function rubricSource(entry: ProductCase): string {
  const { instructions, fixtures } = entry.task.manifest.input
  const ordered = Object.entries(fixtures).sort(([left], [right]) => left < right ? -1 : right < left ? 1 : 0)
  return (instructions ?? '') + '\n\n' + ordered.map(([path, text]) => path + '\n' + text).join('\n\n')
}

function targetOf(text: string, pointer?: string): string | undefined {
  if (pointer === undefined) return text.trim() ? text : undefined
  try {
    const value = readPointer(JSON.parse(text) as unknown, pointer)
    return typeof value === 'string' && value.trim() ? value : undefined
  } catch { return undefined }
}

function combineCost(left: ModelTokenCost, right: ModelTokenCost): ModelTokenCost {
  const total = left.total + right.total
  const modelCalls = left.modelCalls + right.modelCalls
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(modelCalls)) throw new Error('Invalid combined judge usage')
  return { unit: 'tokens', total, modelCalls, complete: left.complete && right.complete }
}

type Billing = { readonly cost: ModelTokenCost, readonly billedUsd?: number, readonly billingComplete?: boolean }

function combinedBilling(left: Billing, right: Billing): { readonly billedUsd?: number, readonly billingComplete?: boolean } {
  for (const item of [left, right]) {
    if (item.billedUsd !== undefined && (!Number.isFinite(item.billedUsd) || item.billedUsd < 0)) {
      throw new RangeError('Invalid judge billing')
    }
    if (item.billingComplete === true && item.cost.modelCalls > 0 && item.billedUsd === undefined) {
      throw new Error('Complete judge billing is missing its amount')
    }
  }
  const any = left.billedUsd !== undefined || right.billedUsd !== undefined ||
    left.billingComplete !== undefined || right.billingComplete !== undefined
  if (!any) return {}
  const known = (left.billedUsd ?? 0) + (right.billedUsd ?? 0)
  if (!Number.isFinite(known)) throw new RangeError('Invalid combined judge billing')
  const completeFor = (item: Billing) => item.billingComplete !== false &&
    (item.cost.modelCalls === 0 ? item.cost.complete : item.billingComplete === true)
  const complete = completeFor(left) && completeFor(right)
  return { ...(left.billedUsd === undefined && right.billedUsd === undefined ? {} : { billedUsd: known }),
    billingComplete: complete }
}

function rowBilling(row: ExecutionRecord, reply: Billing): {
  readonly judgeBilledUsd?: number, readonly judgeBillingComplete?: boolean,
} {
  const previous: Billing = { cost: row.judgeCost ?? { unit: 'tokens', total: 0, modelCalls: 0, complete: true },
    ...(row.judgeBilledUsd === undefined ? {} : { billedUsd: row.judgeBilledUsd }),
    ...(row.judgeBillingComplete === undefined ? {} : { billingComplete: row.judgeBillingComplete }) }
  const combined = combinedBilling(previous, reply)
  return { ...(combined.billedUsd === undefined ? {} : { judgeBilledUsd: combined.billedUsd }),
    ...(combined.billingComplete === undefined ? {} : { judgeBillingComplete: combined.billingComplete }) }
}

async function judgeWithObservedRetry(
  judge: JudgePort, request: JudgeRequest, signal: AbortSignal,
  onRetryError?: (known: Billing) => void,
): Promise<JudgeReply> {
  let first: JudgeReply | undefined
  let retained = false
  const retain = (known: Billing): void => {
    if (onRetryError) { retained = true; onRetryError(known) }
  }
  const attempt = async (): Promise<JudgeReply> => {
    try { return await judge.judge(request, signal) }
    catch (error) {
      const costIsValid = isCostBearingError(error) && Number.isSafeInteger(error.cost.total) && error.cost.total >= 0 &&
        Number.isSafeInteger(error.cost.modelCalls) && error.cost.modelCalls >= 0 &&
        (error.cost.modelCalls !== 0 || error.cost.total === 0)
      if (signal.aborted && costIsValid && isCostBearingError(error)) {
        const amount = 'billedUsd' in error ? error.billedUsd : undefined
        const known: Billing = { cost: error.cost,
          ...(typeof amount === 'number' && Number.isFinite(amount) && amount >= 0 ? { billedUsd: amount } : {}),
          billingComplete: false }
        const combined = first ? { ...combinedBilling(first, known), cost: combineCost(first.cost, known.cost) } : known
        retain({ ...combined, cost: { ...combined.cost, complete: false }, billingComplete: false })
      }
      signal.throwIfAborted()
      if (!costIsValid || !isCostBearingError(error)) throw error
      const billedUsd = 'billedUsd' in error ? error.billedUsd : undefined
      if (billedUsd !== undefined && (typeof billedUsd !== 'number' || !Number.isFinite(billedUsd) || billedUsd < 0)) {
        const known: Billing = { cost: { ...error.cost, complete: false }, billingComplete: false }
        const combined = first ? { ...combinedBilling(first, known), cost: combineCost(first.cost, known.cost) } : known
        retain({ ...combined, cost: { ...combined.cost, complete: false }, billingComplete: false })
        throw error
      }
      return { status: 'failed', reason: 'transport', cost: error.cost,
        ...(billedUsd === undefined ? {} : { billedUsd, billingComplete: true }) }
    }
  }
  const initial = await attempt()
  first = initial
  if (initial.status === 'ok') return initial
  try {
    signal.throwIfAborted()
    const second = await attempt()
    return deepFreeze({ ...second, ...combinedBilling(initial, second), cost: combineCost(initial.cost, second.cost) })
  } catch (error) {
    if (!retained) retain({ cost: { ...initial.cost, complete: false },
      ...(initial.billedUsd === undefined ? {} : { billedUsd: initial.billedUsd }), billingComplete: false })
    throw error
  }
}

export async function judgeWithRetry(judge: JudgePort, request: JudgeRequest, signal: AbortSignal): Promise<JudgeReply> {
  return judgeWithObservedRetry(judge, request, signal)
}

interface JudgingDeps {
  readonly judge: JudgePort
  readonly artifacts: ArtifactStore
  readonly store: Pick<EvalRunStore, 'resolveJudgement'>
  readonly signal: AbortSignal
}

export async function resolveJudgements(
  { judge, artifacts, store, signal }: JudgingDeps,
  suite: ProductSuite,
  cases: readonly ProductCase[],
  records: readonly ExecutionRecord[],
): Promise<number> {
  const byKey = new Map(cases.map(entry => [entry.meta.taskId + '@' + entry.meta.taskVersion, entry]))
  const rubrics = new Map(suite.rubrics.map(rubric => [rubric.id, rubric.text]))
  let resolved = 0
  for (const row of records) {
    signal.throwIfAborted()
    if (row.reason !== 'judge-pending' && row.reason !== 'judge-failed') continue
    const entry = byKey.get(row.key.taskId + '@' + row.key.taskVersion)
    if (!entry?.meta.judge) continue
    const rubric = rubrics.get(entry.meta.judge.rubricId)
    const artifact = row.artifactHash ? artifacts.get(row.artifactHash) : null
    if (!artifact || !rubric) throw new Error('Missing stored evidence or rubric for a pending judgement')
    const answer = artifact.text === undefined ? undefined : targetOf(artifact.text, entry.meta.judge.pointer)
    if (!answer) {
      store.resolveJudgement({ ...row, outcome: 'fail', reason: 'judge-target-missing' })
      resolved++
      continue
    }
    const response = await judgeWithObservedRetry(judge, {
      answer, rubric, input: rubricSource(entry),
      ...(entry.meta.judge.pointer === undefined ? {} : { field: entry.meta.judge.pointer }),
    }, signal, known => {
      const judgeCost = row.judgeCost ? combineCost(row.judgeCost, known.cost) : known.cost
      store.resolveJudgement({ ...row, outcome: 'infra_error', reason: 'judge-failed', judgeCost, ...rowBilling(row, known) })
    })
    if (signal.aborted) {
      const cost = { ...response.cost, complete: false }
      const judgeCost = row.judgeCost ? combineCost(row.judgeCost, cost) : cost
      store.resolveJudgement({ ...row, outcome: 'infra_error', reason: 'judge-failed', judgeCost,
        ...rowBilling(row, { cost, ...(response.billedUsd === undefined ? {} : { billedUsd: response.billedUsd }), billingComplete: false }) })
      signal.throwIfAborted()
    }
    const judgeCost = row.judgeCost ? combineCost(row.judgeCost, response.cost) : response.cost
    if (response.status === 'failed') {
      store.resolveJudgement({ ...row, outcome: 'infra_error', reason: 'judge-failed', judgeCost, ...rowBilling(row, response) })
    } else {
      const decision = response.verdict.verdict
      const outcome = decision === 'correct' ? 'pass' : decision === 'incorrect' ? 'fail' : 'unknown'
      store.resolveJudgement({ ...row, outcome, reason: 'judge-' + decision, judge: response.verdict, judgeCost,
        ...rowBilling(row, response) })
    }
    resolved++
  }
  return resolved
}
