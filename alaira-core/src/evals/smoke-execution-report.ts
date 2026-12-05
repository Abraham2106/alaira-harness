import { meteringEvidenceSchema, reconcilesMetering } from './metering-evidence.ts'

/** Draft execution evidence only; this does not issue or verify a release receipt. */
export type SmokeCaseStatus = 'not-run' | 'passed' | 'failed' | 'judge-pending' | 'infrastructure-error' | 'unknown'

export function smokeCaseStatus(outcome: unknown, reason: unknown): SmokeCaseStatus {
  if (outcome === null && reason === null) return 'not-run'
  if (reason === 'judge-pending') {
    if (outcome !== 'unknown') throw new Error('SMOKE_REPORT_PENDING_OUTCOME')
    return 'judge-pending'
  }
  switch (outcome) {
    case 'pass': return 'passed'
    case 'fail': return 'failed'
    case 'infra_error': return 'infrastructure-error'
    case 'unknown': return 'unknown'
    default: throw new Error('SMOKE_REPORT_OUTCOME')
  }
}

interface CaseEvidence {
  readonly status: SmokeCaseStatus
  readonly turnCompleted: boolean
  readonly responded: boolean
  readonly tokens: number | null
  readonly modelCalls: number | null
  readonly costComplete: boolean | null
}

export interface SmokeExecutionTotals {
  readonly planned: number
  readonly attempted: number
  readonly turnsCompleted: number
  readonly responded: number
  readonly passed: number
  readonly failed: number
  readonly judgePending: number
  readonly infraErrors: number
  readonly unknown: number
  readonly modelCalls: number
  readonly tokens: number
  /** Subject token evidence only; this is not provider billing or judge cost. */
  readonly tokenCostComplete: boolean
}

export function summarizeSmokeDetails(cases: readonly CaseEvidence[]): SmokeExecutionTotals {
  const count = (status: SmokeCaseStatus) => cases.filter(entry => entry.status === status).length
  const modelCalls = cases.reduce((sum, entry) => sum + (entry.modelCalls ?? 0), 0)
  const tokens = cases.reduce((sum, entry) => sum + (entry.tokens ?? 0), 0)
  if (!natural(modelCalls) || !natural(tokens)) throw new Error('SMOKE_REPORT_SUM_OVERFLOW')
  return {
    planned: cases.length, attempted: cases.length - count('not-run'),
    turnsCompleted: cases.filter(entry => entry.turnCompleted).length,
    responded: cases.filter(entry => entry.responded).length,
    passed: count('passed'), failed: count('failed'), judgePending: count('judge-pending'),
    infraErrors: count('infrastructure-error'), unknown: count('unknown'),
    modelCalls, tokens,
    tokenCostComplete: cases.length > 0 && cases.every(entry => entry.costComplete === true),
  }
}

function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function object(value: unknown) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('SMOKE_REPORT_OBJECT')
  return value as Record<string, unknown>
}

const v1Fields = ['planned', 'attempted', 'turnsCompleted', 'responded', 'passed', 'modelCalls', 'tokens'] as const
const v2Fields = [...v1Fields, 'failed', 'judgePending', 'infraErrors', 'unknown', 'tokenCostComplete'] as const

/** Reconcile a report locally, returning only allowlisted aggregate counts and subject-metering completeness. */
export function verifySmokeExecutionReport(raw: unknown): readonly SmokeExecutionTotals[] {
  const { format, version, results, provenance, host } = object(raw)
  if (format !== 'alaira-smoke-execution-report' || (version !== 1 && version !== 2 && version !== 3) ||
      !Array.isArray(results) || results.length === 0) throw new Error('SMOKE_REPORT_FORMAT')
  if (version === 3) verifyProvenance(provenance, host)
  return results.map(result => {
    const { summary, details, tariff } = object(result)
    if (!Array.isArray(details) || details.length === 0) throw new Error('SMOKE_REPORT_DETAILS')
    const price = version === 3 ? verifyTariff(tariff) : null
    const seen = new Set<string>()
    const billingRows: SummaryBillingRow[] = []
    const total = summarizeSmokeDetails(details.map(value => {
      const { taskId, version: taskVersion, outcome, reason, attempted, turnCompleted, responded, tokens, modelCalls, costComplete, status, usage, metering, billing, judgeBilling } = object(value)
      if (typeof taskId !== 'string' || !taskId || typeof taskVersion !== 'string' || !taskVersion ||
          (reason !== null && typeof reason !== 'string')) throw new Error('SMOKE_REPORT_CASE')
      const key = JSON.stringify([taskId, taskVersion])
      if (seen.has(key)) throw new Error('SMOKE_REPORT_DUPLICATE_CASE')
      seen.add(key)
      const classified = smokeCaseStatus(outcome, reason)
      if (version !== 1 && status !== classified) throw new Error('SMOKE_REPORT_STATUS')
      if (attempted !== (classified !== 'not-run') || typeof turnCompleted !== 'boolean' ||
          typeof responded !== 'boolean') throw new Error('SMOKE_REPORT_FLAGS')
      if (version === 3) {
        const bill = verifyBilling(billing, price, usage, attempted)
        const judge = verifyJudgeBilling(judgeBilling, attempted)
        billingRows.push({ ...bill, judge, attempted, subjectComplete: costComplete === true })
      }
      if (!attempted) {
        if (tokens !== null || modelCalls !== null || costComplete !== null || responded || turnCompleted || metering != null || usage != null) {
          throw new Error('SMOKE_REPORT_METERING')
        }
        return { status: classified, turnCompleted, responded, tokens, modelCalls, costComplete }
      }
      if (!natural(tokens) || !natural(modelCalls) || typeof costComplete !== 'boolean' ||
          (modelCalls === 0 && tokens !== 0) || (turnCompleted && modelCalls === 0) ||
          (classified === 'passed' && costComplete && (!responded || !turnCompleted))) {
        throw new Error('SMOKE_REPORT_METERING')
      }
      if (version === 3 && host === 'dsh-sdk' &&
          ((modelCalls > 0 && metering == null) || (costComplete && modelCalls === 0))) {
        throw new Error('SMOKE_REPORT_ATTEMPTS')
      }
      let buckets: { inputTokens: number; outputTokens: number } | undefined
      if (usage != null) {
        const { inputTokens, outputTokens } = object(usage)
        if (!natural(inputTokens) || !natural(outputTokens) || !natural(inputTokens + outputTokens) ||
            (inputTokens + outputTokens > tokens || (costComplete && inputTokens + outputTokens !== tokens))) throw new Error('SMOKE_REPORT_USAGE')
        buckets = { inputTokens, outputTokens }
      }
      if (metering != null) {
        try {
          if (!reconcilesMetering(meteringEvidenceSchema.parse(metering), modelCalls, tokens, costComplete, buckets)) {
            throw new Error()
          }
        } catch { throw new Error('SMOKE_REPORT_ATTEMPTS') }
      }
      return { status: classified, turnCompleted, responded, tokens, modelCalls, costComplete }
    }))
    const claimed = object(summary)
    for (const field of version === 1 ? v1Fields : v2Fields) {
      if (total[field] !== claimed[field]) throw new Error('SMOKE_REPORT_TOTAL_' + field)
    }
    if (version === 3) verifyCostSummary(claimed.cost, price, billingRows, total.passed)
    return total
  })
}


function digest(value: unknown): boolean {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
}

function verifyProvenance(value: unknown, host: unknown): void {
  const { configDigest, dsh } = object(value)
  if (!digest(configDigest)) throw new Error('SMOKE_REPORT_CONFIG_DIGEST')
  if (host !== 'dsh-sdk') {
    if (host !== 'llama.cpp' || dsh !== null) throw new Error('SMOKE_REPORT_HOST')
    return
  }
  const { entrySha256, nodeSha256, basePatchSha256, noDelegationPatchSha256, profilePatchSha256, verifierSha256 } = object(dsh)
  if (![entrySha256, nodeSha256, noDelegationPatchSha256].every(digest) ||
      (profilePatchSha256 !== null && !digest(profilePatchSha256)) ||
      !Array.isArray(basePatchSha256) || !basePatchSha256.every(digest) ||
      !Array.isArray(verifierSha256) || verifierSha256.length !== 3 || !verifierSha256.every(digest)) {
    throw new Error('SMOKE_REPORT_DSH_PROVENANCE')
  }
}

function amount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function verifyTariff(raw: unknown) {
  if (raw === null) return null
  const { currency, asOf, inputPerMTok, outputPerMTok, sourceDigest } = object(raw)
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) || typeof asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asOf) ||
      !Number.isFinite(Date.parse(asOf)) || new Date(asOf).toISOString().slice(0, 10) !== asOf || !amount(inputPerMTok) || !amount(outputPerMTok) || !digest(sourceDigest)) {
    throw new Error('SMOKE_REPORT_TARIFF')
  }
  return { currency, inputPerMTok, outputPerMTok }
}

function verifyBilling(raw: unknown, tariff: ReturnType<typeof verifyTariff>, usage: unknown, attempted: boolean): { providerReportedUsd: number | null; estimate: number | null } {
  const { providerReportedUsd, estimated } = object(raw)
  if (providerReportedUsd !== null && (!attempted || !amount(providerReportedUsd))) throw new Error('SMOKE_REPORT_PROVIDER_BILLING')
  if (tariff === null || usage == null || !attempted) {
    if (estimated !== null) throw new Error('SMOKE_REPORT_ESTIMATION')
    return { providerReportedUsd, estimate: null }
  }
  const { inputTokens, outputTokens } = object(usage)
  const { currency, amount: estimate } = object(estimated)
  if (!natural(inputTokens) || !natural(outputTokens) || !amount(estimate) || currency !== tariff.currency ||
      estimate !== inputTokens / 1_000_000 * tariff.inputPerMTok + outputTokens / 1_000_000 * tariff.outputPerMTok) {
    throw new Error('SMOKE_REPORT_ESTIMATION')
  }
  return { providerReportedUsd, estimate }
}

function verifyJudgeBilling(raw: unknown, attempted: boolean) {
  if (raw === undefined) return null
  const { modelCalls, tokenCostComplete, providerReportedUsd, billingComplete } = object(raw)
  if (!attempted || !natural(modelCalls) || typeof tokenCostComplete !== 'boolean' || typeof billingComplete !== 'boolean' ||
      (providerReportedUsd !== null && (!amount(providerReportedUsd) || modelCalls === 0)) ||
      (billingComplete && modelCalls > 0 && providerReportedUsd === null)) throw new Error('SMOKE_REPORT_JUDGE_BILLING')
  return { modelCalls, tokenCostComplete, providerReportedUsd, billingComplete }
}

interface SummaryBillingRow extends ReturnType<typeof verifyBilling> {
  readonly attempted: boolean
  readonly subjectComplete: boolean
  readonly judge: ReturnType<typeof verifyJudgeBilling>
}

function verifyCostSummary(raw: unknown, tariff: ReturnType<typeof verifyTariff>, rows: readonly SummaryBillingRow[], passed: number) {
  const { unit, total, completed, perCompleted, complete, basis } = object(raw)
  if (typeof unit !== 'string' || !unit || !amount(total) || completed !== passed || typeof complete !== 'boolean' ||
      perCompleted !== (complete && passed > 0 ? total / passed : null)) throw new Error('SMOKE_REPORT_COST_SUMMARY')
  if (complete && rows.some(row => !row.attempted || !row.subjectComplete ||
      (row.judge !== null && !row.judge.tokenCostComplete))) throw new Error('SMOKE_REPORT_COST_SUMMARY')
  // Local duration/pricing is not present in v3; only the tier above is reconcilable.
  if (tariff === null) {
    if (basis !== undefined || (complete && rows.some(row => (row.judge?.modelCalls ?? 0) > 0))) {
      throw new Error('SMOKE_REPORT_COST_SUMMARY')
    }
    return
  }
  let expected = 0, all = true, sawInvoice = false, sawEstimate = false
  const usd = tariff.currency === 'USD'
  for (const row of rows) {
    if (!row.attempted) { all = false; continue }
    if (!row.subjectComplete || (row.judge !== null && !row.judge.tokenCostComplete)) all = false
    if (usd && row.providerReportedUsd !== null) {
      expected += row.providerReportedUsd
      sawInvoice = true
    } else if (row.estimate !== null) {
      expected += row.estimate
      if (usd) sawEstimate = true
    } else all = false
    if (row.judge && row.judge.modelCalls > 0) {
      if (usd && row.judge.providerReportedUsd !== null) {
        expected += row.judge.providerReportedUsd
        sawInvoice = true
      }
      if (!usd || !row.judge.billingComplete || row.judge.providerReportedUsd === null) all = false
    }
  }
  const expectedBasis = sawInvoice && sawEstimate ? 'mixed' : sawInvoice ? 'reported' : sawEstimate ? 'estimated' : undefined
  if (unit !== tariff.currency || total !== expected || complete !== all || basis !== expectedBasis) {
    throw new Error('SMOKE_REPORT_COST_SUMMARY')
  }
}
