/**
 * Append-only receipts of one round. A row counts toward resume only under the frozen plan digest and when it is
 * complete (complete token cost, pass/fail verification, complete policy audit). Infrastructure rows are kept as
 * evidence and never count. Each (task, arm, attempt) is completed at most once; a duplicate append is refused.
 */
import { appendFileSync, closeSync, existsSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import type { Arm } from './plan.ts'
import { attemptId, completeAttempt, parseReceiptLines, validateReceipts } from './evidence.mjs'

export interface AttemptKey { readonly task: string, readonly arm: Arm, readonly attempt: number }

export interface AttemptReceipt extends AttemptKey {
  readonly status: 'pass' | 'fail' | 'error' | 'unsupported' | 'infra'
  readonly category?: string
  readonly usage?: { readonly inputTokens: number, readonly outputTokens: number }
  readonly cost?: { readonly unit: 'tokens', readonly total: number, readonly modelCalls: number, readonly complete: boolean } | null
  readonly policyAudit?: { readonly state: string, readonly violations: number }
  readonly retryAfterSeconds?: number
  readonly budget?: { readonly strict: boolean }
  readonly wallMs: number
  readonly timing?: { readonly gapWaitMs: number, readonly providerMs: number }
  readonly toolObservation?: unknown
  readonly egress?: { readonly forwarded: number, readonly blocked: number }
}

export const isComplete = (r: AttemptReceipt): boolean => completeAttempt(r)
const keyOf = (k: AttemptKey) => attemptId(k.task, k.arm, k.attempt)

export class DuplicateReceiptError extends Error {}

/** A second launcher fails closed. A hard crash leaves a lock for operator reconciliation. */
export function acquireRoundLock(path: string): () => void {
  const fd = openSync(path, 'wx')
  try { writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })) }
  catch (error) { closeSync(fd); unlinkSync(path); throw error }
  let released = false
  return () => { if (!released) { released = true; closeSync(fd); unlinkSync(path) } }
}

export class ReceiptStore {
  readonly #path: string
  readonly #planDigest: string
  readonly #complete = new Map<string, AttemptReceipt>()
  readonly #observations: AttemptReceipt[] = []

  constructor(path: string, planDigest: string) {
    this.#path = path
    this.#planDigest = planDigest
    if (!existsSync(path)) return
    const evidence = validateReceipts(parseReceiptLines(readFileSync(path, 'utf8')), planDigest)
    for (const [key, row] of evidence.complete) this.#complete.set(key, row)
    this.#observations.push(...evidence.attempts)
  }

  observed(task: string, arm: Arm): readonly AttemptReceipt[] {
    return this.#observations.filter(r => r.task === task && r.arm === arm)
  }

  completed(key: AttemptKey): AttemptReceipt | undefined { return this.#complete.get(keyOf(key)) }

  append(receipt: AttemptReceipt): void {
    if (isComplete(receipt) && this.#complete.has(keyOf(receipt))) throw new DuplicateReceiptError('attempt already completed: ' + keyOf(receipt))
    appendFileSync(this.#path, JSON.stringify({ planDigest: this.#planDigest, at: new Date().toISOString(), ...receipt }) + '\n')
    this.#observations.push(receipt)
    if (isComplete(receipt)) this.#complete.set(keyOf(receipt), receipt)
  }

  /** Terminal row of a window: how it ended and what coverage it reached. */
  close(terminal: string, details: Record<string, unknown>): void {
    appendFileSync(this.#path, JSON.stringify({ planDigest: this.#planDigest, at: new Date().toISOString(), terminal, ...details }) + '\n')
  }

  completePairs(tasks: readonly string[]): number {
    return tasks.filter(task => this.completed({ task, arm: 'base', attempt: 1 }) && this.completed({ task, arm: 'candidate', attempt: 1 })).length
  }
}
