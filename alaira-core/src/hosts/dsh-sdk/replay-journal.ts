/**
 * Host-only replay journal for resuming interrupted evaluations across quota windows without repeating valid work.
 *
 * A finished evaluation is appended with an identity key: task id, version and manifest hash, the exact candidate
 * profile bytes, the evaluator fingerprint, and provider, model and output limit. A later evaluation with the same key
 * returns the recorded result (verification, cost, usage, policy audit) instead of running inference; the k-th call
 * with one key in a process replays the k-th recorded row, so repetitions are not collapsed. Only complete rows are
 * appended: complete token cost, a pass or fail verification, and (when audited) a complete policy audit. Every row
 * carries a digest of its own content; a row whose digest does not match fails closed. The journal never changes how a
 * result is scored; the gate sees the same verification and the same originally spent cost.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { isAbsolute } from 'node:path'
import type { TaskEvaluationResultPort } from '../../tasks/ports.ts'

export interface ReplayKeyInput {
  readonly taskId: string, readonly taskVersion: string, readonly manifestHash: string
  readonly profile: string, readonly evaluatorFingerprint: string
  readonly provider: string, readonly model: string, readonly maxTokens: number | null
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
export const replayKey = (k: ReplayKeyInput): string => sha(JSON.stringify([k.taskId, k.taskVersion, k.manifestHash, sha(k.profile),
  k.evaluatorFingerprint, k.provider, k.model, k.maxTokens]))

export function replayable(result: TaskEvaluationResultPort, audited: boolean): boolean {
  return result.cost.complete === true && (result.verification.status === 'pass' || result.verification.status === 'fail')
    && (!audited || result.policyAudit?.state === 'complete')
}

export class ReplayJournal {
  readonly #path: string
  readonly #rows = new Map<string, TaskEvaluationResultPort[]>()
  readonly #served = new Map<string, number>()
  #replayed = 0
  constructor(path: string) {
    if (!isAbsolute(path)) throw new Error('replay-journal: path must be absolute')
    this.#path = path
    if (!existsSync(path)) return
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      if (!line.trim()) continue
      const row = JSON.parse(line) as { key: string, result: TaskEvaluationResultPort, digest: string }
      if (typeof row.key !== 'string' || sha(JSON.stringify([row.key, row.result])) !== row.digest) {
        throw new Error('replay-journal: row digest mismatch')
      }
      const list = this.#rows.get(row.key) ?? []
      list.push(row.result)
      this.#rows.set(row.key, list)
    }
  }
  /** Number of results served from the journal in this process. */
  get replayed(): number { return this.#replayed }
  /** Next recorded result for this key, or undefined when the evaluation must run. */
  take(key: string): TaskEvaluationResultPort | undefined {
    const n = this.#served.get(key) ?? 0
    const row = this.#rows.get(key)?.[n]
    if (row === undefined) return undefined
    this.#served.set(key, n + 1)
    this.#replayed++
    return structuredClone(row)
  }
  /** Append a freshly observed complete result; it counts as served for this process. */
  append(key: string, result: TaskEvaluationResultPort, audited: boolean): void {
    if (!replayable(result, audited)) return
    const stored = JSON.parse(JSON.stringify({ cost: result.cost, verification: result.verification,
      ...(result.policyAudit ? { policyAudit: result.policyAudit } : {}), ...(result.usage ? { usage: result.usage } : {}) }))
    appendFileSync(this.#path, JSON.stringify({ key, result: stored, digest: sha(JSON.stringify([key, stored])) }) + '\n', { mode: 0o600 })
    const list = this.#rows.get(key) ?? []
    list.push(stored)
    this.#rows.set(key, list)
    this.#served.set(key, (this.#served.get(key) ?? 0) + 1)
  }
}
