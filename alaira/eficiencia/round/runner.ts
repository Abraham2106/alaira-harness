/**
 * Round orchestration as a small state machine over an injected attempt port, so it is testable without DSH, the
 * provider or the egress proxy. It decides order (base/candidate alternate per task), the control's extra attempt,
 * when to stop (provider 429, egress refusal, repeated infrastructure failures) and the terminal state of a window.
 */
import type { Arm } from './plan.ts'
import { controlDue } from './evidence.mjs'
import { isComplete, type AttemptKey, type AttemptReceipt, type ReceiptStore } from './receipts.ts'

/** How one attempt ended, as far as continuing the window is concerned. */
export type AttemptSignal = 'ok' | 'infra' | 'egress-blocked' | 'rate-limit-daily' | 'rate-limit-transient'

export type AttemptPort = (key: AttemptKey, remainingTokens: number | null) => Promise<{ readonly receipt: AttemptReceipt, readonly signal: AttemptSignal }>

export type Terminal = 'complete' | 'incomplete' | 'paused-daily' | 'paused-transient' | 'egress-blocked' | 'awaiting-authorization' | 'preflight-failed' | 'awaiting-budget-enforcement'

/** Process exit codes; the scheduler reads them (EFICIENCIA-PROTOCOLO.md). */
export const EXIT_CODE: Readonly<Record<Terminal, number>> = {
  complete: 0, incomplete: 70, 'paused-transient': 74, 'paused-daily': 75, 'egress-blocked': 76, 'awaiting-authorization': 77, 'preflight-failed': 78, 'awaiting-budget-enforcement': 79,
}

export interface RunnerOptions {
  readonly tasks: readonly string[]
  readonly store: ReceiptStore
  readonly attempt: AttemptPort
  /** Per-task budget: the control's extra base attempt runs only if the first one used less than half of it. */
  readonly taskTokenBudget: number | null
  /** Consecutive infrastructure failures that stop the window (no blind retries). */
  readonly maxConsecutiveInfra?: number
  readonly pause?: () => Promise<void>
}

export interface RoundOutcome { readonly terminal: Terminal, readonly completePairs: number, readonly of: number }

const STOP: Partial<Record<AttemptSignal, Terminal>> = {
  'egress-blocked': 'egress-blocked', 'rate-limit-daily': 'paused-daily', 'rate-limit-transient': 'paused-transient',
}

export async function runRound(options: RunnerOptions): Promise<RoundOutcome> {
  const { tasks, store, attempt, taskTokenBudget, maxConsecutiveInfra = 3, pause = async () => {} } = options
  let consecutiveInfra = 0

  /** Run one attempt unless it is already complete; returns the receipt or the terminal that stops the window. */
  const run = async (key: AttemptKey): Promise<{ receipt?: AttemptReceipt, stop?: Terminal }> => {
    const prior = store.completed(key)
    if (prior) return { receipt: prior }
    const priorRows = store.observed(key.task, key.arm)
    // Count all observed spend; the evidence reader marks unknown metering as unverified.
    const remaining = taskTokenBudget === null ? null : taskTokenBudget - priorRows.reduce((sum, r) => sum + (r.cost?.total ?? 0), 0)
    if (remaining !== null && remaining <= 0) return {}
    const { receipt, signal } = await attempt(key, remaining)
    store.append(receipt)
    await pause()
    const stop = STOP[signal]
    if (stop) return { receipt, stop }
    if (signal === 'infra' || !isComplete(receipt)) {
      consecutiveInfra++
      return consecutiveInfra >= maxConsecutiveInfra ? { receipt, stop: 'paused-transient' } : { receipt }
    }
    consecutiveInfra = 0
    return { receipt }
  }

  let stop: Terminal | undefined
  let retryAfter: number | undefined
  outer: for (const [index, task] of tasks.entries()) {
    const order: readonly Arm[] = index % 2 === 0 ? ['base', 'candidate'] : ['candidate', 'base']
    for (const arm of order) {
      const first = await run({ task, arm, attempt: 1 })
      if (first.stop) { stop = first.stop; retryAfter = first.receipt?.retryAfterSeconds; break outer }
      const r = first.receipt
      const controlRetry = arm === 'base' && r !== undefined && controlDue(r, taskTokenBudget)
      if (controlRetry) {
        const second = await run({ task, arm: 'base', attempt: 2 })
        if (second.stop) { stop = second.stop; retryAfter = second.receipt?.retryAfterSeconds; break outer }
      }
    }
  }
  const completePairs = store.completePairs(tasks)
  const controlsComplete = tasks.every(task => {
    const base = store.completed({ task, arm: 'base', attempt: 1 })
    return base !== undefined && (!controlDue(base, taskTokenBudget) || store.completed({ task, arm: 'base', attempt: 2 }) !== undefined)
  })
  const noObservedOverrun = taskTokenBudget === null || tasks.every(task => (['base', 'candidate'] as const).every(arm =>
    store.observed(task, arm).reduce((sum, r) => sum + (r.cost?.total ?? 0), 0) <= taskTokenBudget))
  const terminal: Terminal = stop ?? (completePairs === tasks.length && controlsComplete && noObservedOverrun ? 'complete' : 'incomplete')
  store.close(terminal, { completePairs, of: tasks.length, ...(retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter }) })
  return { terminal, completePairs, of: tasks.length }
}
