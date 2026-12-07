/**
 * Translate one evaluation (its settled result, the egress report and the observer row) into a receipt and the
 * signal the runner needs. Pure: no I/O, so every outcome path is unit-tested.
 * Precedence: an egress refusal outranks everything (the attempt is void); then a provider 429 (daily or transient);
 * then the evaluation's own outcome. A rejected evaluation without either is infrastructure (timeout or other).
 */
import type { EgressReport } from '../egress/proxy.ts'
import type { EvaluationResult } from './environment.ts'
import type { AttemptKey, AttemptReceipt } from './receipts.ts'
import type { AttemptSignal } from './runner.ts'

export interface AttemptFacts {
  readonly key: AttemptKey
  readonly result: PromiseSettledResult<EvaluationResult>
  readonly egress: Pick<EgressReport, 'forwarded' | 'blocked' | 'rateLimit' | 'budgetBlocked' | 'retryAfterSeconds' | 'timing'>
  readonly wallMs: number
  readonly deadlineMs: number
  readonly observation: unknown
  /** Cost carried by a rejected evaluation, when the host reported one. */
  readonly failureCost?: AttemptReceipt['cost']
}

export function toAttempt(f: AttemptFacts): { receipt: AttemptReceipt, signal: AttemptSignal } {
  const { gapWaitMs, providerMs } = f.egress.timing
  const common = { ...f.key, wallMs: f.wallMs, toolObservation: f.observation, egress: { forwarded: f.egress.forwarded, blocked: f.egress.blocked },
    timing: { gapWaitMs, providerMs } }
  if (f.egress.budgetBlocked) return { receipt: { ...common, status: 'infra', category: 'budget-exhausted', cost: f.failureCost ?? null }, signal: 'infra' }
  if (f.egress.blocked > 0) return { receipt: { ...common, status: 'infra', category: 'egress-blocked', cost: f.failureCost ?? null }, signal: 'egress-blocked' }
  if (f.egress.rateLimit) {
    return { receipt: { ...common, status: 'infra', category: 'rate-limit-' + f.egress.rateLimit, cost: f.failureCost ?? null,
      ...(f.egress.retryAfterSeconds !== undefined ? { retryAfterSeconds: f.egress.retryAfterSeconds } : {}) },
      signal: f.egress.rateLimit === 'daily' ? 'rate-limit-daily' : 'rate-limit-transient' }
  }
  if (f.result.status === 'rejected') {
    const category = f.wallMs >= f.deadlineMs - 1000 ? 'timeout' : 'evaluation-error'
    return { receipt: { ...common, status: 'infra', category, cost: f.failureCost ?? null }, signal: 'infra' }
  }
  const r = f.result.value
  return { receipt: { ...common, status: r.status, usage: r.usage, cost: r.cost, policyAudit: r.policyAudit }, signal: 'ok' }
}
