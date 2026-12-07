import { readFileSync } from 'node:fs'
import { validateReceipts } from './receipt-evidence.mjs'
import type { AttemptReceipt as LegacyEfficiencyAttempt } from './receipts.ts'

type EfficiencyStatus = LegacyEfficiencyAttempt['status']

interface ReceiptCost {
  /** Unit of the reported total, when recorded. */
  readonly unit?: 'tokens'
  /** Cost reported by the evaluator, which may be partial. */
  readonly total: number
  /** Number of model calls, when recorded. */
  readonly modelCalls?: number
  /** Whether the evaluator accounted for every model call. */
  readonly complete: boolean
}

interface ReceiptEgress {
  /** Requests forwarded by the egress proxy. */
  readonly forwarded?: number
  /** Requests blocked by the egress proxy. */
  readonly blocked?: number
  /** Distinct egress rule violations recorded for the attempt. */
  readonly rules?: readonly string[]
}

interface MixBudget {
  /** Token cap, or null for measurement-only runs. */
  readonly cap?: number | null
  /** Tokens charged by the ledger, including outstanding reservations. */
  readonly charged?: number
  /** Tokens remaining under the cap, or null for measurement-only runs. */
  readonly remaining?: number | null
  /** Number of requests reserved or dispatched by the ledger. */
  readonly reserved?: number
  /** Number of requests whose usage remains unsettled. */
  readonly unsettled?: number
  /** Whether the ledger recorded a discrepancy. */
  readonly discrepant?: boolean
}

interface ReceiptMetadata {
  /** Version of the canonical receipt schema. */
  readonly receiptVersion: 1
  /** Timestamp of the persisted row, when recorded. */
  readonly at?: string
  /** Provider-requested delay before retrying, when recorded. */
  readonly retryAfterSeconds?: number | null
}

interface AttemptFields<Status extends EfficiencyStatus | 'incomplete'> extends ReceiptMetadata {
  /** Task identifier in the source evaluation plan. */
  readonly task: string
  /** Outcome recorded by the source route. */
  readonly status: Status
  /** Evaluator-reported cost, or null when explicitly unavailable. */
  readonly cost?: ReceiptCost | null
  /** Request counts and rule violations observed by the egress proxy. */
  readonly egress?: ReceiptEgress
}

interface EfficiencyAttemptReceipt extends AttemptFields<EfficiencyStatus> {
  /** Evaluation route that produced this row. */
  readonly source: 'efficiency'
  /** Digest of the frozen efficiency plan. */
  readonly planDigest: string
  /** Efficiency comparison arm. */
  readonly arm: LegacyEfficiencyAttempt['arm']
  /** Ordinal of the attempt within its task and arm. */
  readonly attempt: number
  /** Elapsed wall-clock time in milliseconds. */
  readonly wallMs: number
  /** Egress timing totals, when recorded. */
  readonly timing?: LegacyEfficiencyAttempt['timing']
  /** Infrastructure failure category, when recorded. */
  readonly category?: string
  /** Input and output token counts observed by the evaluator. */
  readonly usage?: LegacyEfficiencyAttempt['usage']
  /** Audit state and violation count reported by the evaluator. */
  readonly policyAudit?: { readonly state: string, readonly violations?: number } | null
  /** Whether the attempt ran under a strict token budget. */
  readonly budget?: LegacyEfficiencyAttempt['budget']
  /** Tool and provider observations recorded for the turn. */
  readonly toolObservation?: unknown
}

export interface MixAttemptReceipt extends AttemptFields<EfficiencyStatus | 'incomplete'> {
  /** Evaluation route that produced this row. */
  readonly source: 'mix'
  /** Identity of the approved baseline evaluation window. */
  readonly identity: string
  /** Digest of the launcher revision that wrote the row. */
  readonly launcherRevision?: string
  /** Whether the launcher ran against a live provider. */
  readonly live: boolean
  /** Whether the baseline accepted the attempt as complete. */
  readonly complete: boolean
  /** Policy violation count, or null when unavailable. */
  readonly violations?: number | null
  /** Budget ledger snapshot at the end of the attempt. */
  readonly budget?: MixBudget | null
  /** Provider rate limit recorded for the attempt. */
  readonly rateLimit?: 'daily' | 'transient' | null
  /** Evaluator rejection reason, or null when there was no rejection. */
  readonly evaluatorFailure?: string | null
}

interface EfficiencyClosingReceipt extends ReceiptMetadata {
  /** Evaluation route that produced this row. */
  readonly source: 'efficiency'
  /** Digest of the frozen efficiency plan. */
  readonly planDigest: string
  /** Reason the evaluation window closed. */
  readonly terminal: string
  /** Number of task pairs completed when the window closed. */
  readonly completePairs: number
  /** Total number of task pairs in the window. */
  readonly of: number
}

/** Versioned representation of both legacy attempt logs, including efficiency window closures. */
export type AttemptReceipt = EfficiencyAttemptReceipt | MixAttemptReceipt | EfficiencyClosingReceipt

type EfficiencyRow = Omit<EfficiencyAttemptReceipt, 'source' | 'receiptVersion'>
  | Omit<EfficiencyClosingReceipt, 'source' | 'receiptVersion'>

type MixAttemptRow = Omit<MixAttemptReceipt, 'source' | 'receiptVersion' | 'cost' | 'egress'> & {
  readonly reportedCost?: ReceiptCost | null
  readonly requests?: number
  readonly blocked?: number
  readonly rules?: readonly string[]
}

/** Attach schema information while retaining the original efficiency fields. */
export function fromEfficiencyRow(row: EfficiencyRow): EfficiencyAttemptReceipt | EfficiencyClosingReceipt {
  return { ...row, receiptVersion: 1, source: 'efficiency' }
}

/** Move Mix's reported cost and request counts into the canonical fields. */
export function fromMixAttemptRow(row: MixAttemptRow): MixAttemptReceipt {
  const { reportedCost, requests, blocked, rules, ...fields } = row
  const egress = {
    ...(requests === undefined ? {} : { forwarded: requests }),
    ...(blocked === undefined ? {} : { blocked }),
    ...(rules === undefined ? {} : { rules }),
  }
  return {
    ...fields, receiptVersion: 1, source: 'mix',
    ...(reportedCost === undefined ? {} : { cost: reportedCost }),
    ...(Object.keys(egress).length ? { egress } : {}),
  }
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const string = (value: unknown): value is string => typeof value === 'string'
const boolean = (value: unknown): value is boolean => typeof value === 'boolean'
const date = (value: unknown) => string(value) && Number.isFinite(Date.parse(value))
const optional = (value: unknown, check: (value: unknown) => boolean) => value === undefined || check(value)
const optionalNullable = (value: unknown, check: (value: unknown) => boolean) => value === null || optional(value, check)
const rules = (value: unknown) => Array.isArray(value) && value.every(string)
const statuses = ['pass', 'fail', 'error', 'unsupported', 'infra', 'incomplete']

function efficiencyDetails(row: Record<string, unknown>): boolean {
  return optional(row.category, string) &&
    optionalNullable(row.policyAudit, audit => record(audit) && string(audit.state) && optional(audit.violations, count)) &&
    optional(row.budget, budget => record(budget) && boolean(budget.strict)) &&
    optional(row.egress, egress => record(egress) && optional(egress.forwarded, count) &&
      optional(egress.blocked, count) && optional(egress.rules, rules))
}

function mixCost(value: unknown): boolean {
  return record(value) && count(value.total) && boolean(value.complete) &&
    (value.unit === undefined || value.unit === 'tokens') && optional(value.modelCalls, count)
}

function mixBudget(value: unknown): boolean {
  return record(value) && optionalNullable(value.cap, count) && optionalNullable(value.remaining, count) &&
    optional(value.charged, count) && optional(value.reserved, count) && optional(value.unsettled, count) &&
    optional(value.discrepant, boolean)
}

function isMixAttempt(row: Record<string, unknown>): row is Record<string, unknown> & MixAttemptRow {
  return string(row.identity) && row.identity.length > 0 && string(row.task) && row.task.length > 0 &&
    boolean(row.live) && boolean(row.complete) && string(row.status) && statuses.includes(row.status) &&
    optional(row.at, date) && optional(row.launcherRevision, string) && optionalNullable(row.violations, count) &&
    optionalNullable(row.evaluatorFailure, string) && optionalNullable(row.reportedCost, mixCost) &&
    optionalNullable(row.budget, mixBudget) && optional(row.requests, count) && optional(row.blocked, count) &&
    optional(row.rules, rules) && (row.rateLimit === undefined || row.rateLimit === null ||
      row.rateLimit === 'daily' || row.rateLimit === 'transient')
}

function decodeRow(row: unknown): AttemptReceipt {
  if (record(row) && !('receiptVersion' in row) && optionalNullable(row.retryAfterSeconds, count)) {
    if (string(row.planDigest) && row.planDigest.length > 0 && !('identity' in row)) {
      validateReceipts([row], row.planDigest)
      if ('task' in row && !efficiencyDetails(row)) throw new Error('malformed efficiency attempt receipt')
      return fromEfficiencyRow(row as EfficiencyRow)
    }
    if (!('planDigest' in row) && !('terminal' in row) && isMixAttempt(row)) {
      return fromMixAttemptRow(row)
    }
  }
  throw new Error('unknown or malformed attempt receipt (expected efficiency or Mix)')
}

/** Read legacy JSONL rows in file order, including window closures and incomplete attempts. */
export function readAttemptReceipts(path: string): AttemptReceipt[] {
  const receipts: AttemptReceipt[] = []
  for (const [index, line] of readFileSync(path, 'utf8').split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    const location = `${path}:${index + 1}`
    let row: unknown
    try {
      row = JSON.parse(line)
    } catch (cause) {
      throw new Error(`${location}: invalid attempt receipt JSON`, { cause })
    }
    try {
      receipts.push(decodeRow(row))
    } catch (cause) {
      throw new Error(`${location}: ${(cause as Error).message}`, { cause })
    }
  }
  return receipts
}

/** Read a Mix attempt log and reject receipts from other sources. */
export function readMixAttemptReceipts(path: string): MixAttemptReceipt[] {
  return readAttemptReceipts(path).map(receipt => {
    if (receipt.source !== 'mix') throw new Error(`${path}: expected a Mix attempt receipt`)
    return receipt
  })
}
