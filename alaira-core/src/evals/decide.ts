import { hashValue } from '../tasks/canonical.ts'
import { deepFreeze } from '../util.ts'
import { summarizeCost } from './cost.ts'
import { meetsFloor } from './floor.ts'
import { scoreGroup } from './stats.ts'
import type { EvalSplit, ExecutionKey, ExecutionRecord, ProductCase, ProductSuite, RunContext, Selection, Variant, VariantReport } from './types.ts'

function caseKey(entry: ProductCase): string {
  return entry.meta.taskId + '@' + entry.meta.taskVersion
}

function observedKey(record: ExecutionRecord): string {
  return record.key.taskId + '@' + record.key.taskVersion
}

export interface ComparableReport extends VariantReport {
  readonly comparisonDigest: string
  readonly uncalibratedJudgements: number
}

/** One variant, with every planned execution in the denominator. */
export function decideVariant(
  suite: ProductSuite,
  split: EvalSplit,
  variant: Variant,
  records: readonly ExecutionRecord[],
  context: RunContext,
): ComparableReport {
  if (context.suiteHash !== suite.suiteHash || context.policyHash !== suite.policyHash) {
    throw new Error('Report context does not match suite or policy')
  }
  const cases = suite.cases.filter(entry => entry.meta.split === split)
  if (cases.length === 0) throw new Error('Cannot report an empty split')
  if (records.some(record => record.key.runId !== context.runId || record.key.variantKey !== variant.key)) {
    throw new Error('Evaluation records belong to another run or variant')
  }

  const planned = cases.map(entry => ({ caseKey: caseKey(entry), repetitions: suite.policy.repetitions }))
  const executions: ExecutionKey[] = planned.flatMap(({ caseKey: key, repetitions }) => {
    const entry = cases.find(item => caseKey(item) === key)
    if (!entry) throw new Error('Planned case is absent from the suite')
    return Array.from({ length: repetitions }, (_, index) => ({
      runId: context.runId, variantKey: variant.key, taskId: entry.meta.taskId,
      taskVersion: entry.meta.taskVersion, repetition: index + 1,
    }))
  })
  const expected = executions.length
  const judged = new Set(cases.filter(entry => entry.meta.judge !== undefined).map(caseKey))
  const untrusted = (record: ExecutionRecord): boolean => !context.judgeCalibrated && judged.has(observedKey(record)) &&
    (record.judge !== undefined || record.reason.startsWith('judge-') && record.reason !== 'judge-target-missing')
  const uncalibratedJudgements = records.filter(untrusted).length
  const confirmed = records.map(record => untrusted(record) && record.outcome !== 'infra_error'
    ? { ...record, outcome: 'unknown' as const } : record)
  // If the judge is uncalibrated, rule a variant out only when even awarding all of its untrusted judgments could not meet the floors.
  const possible = records.map(record => untrusted(record) && record.outcome !== 'infra_error'
    ? { ...record, outcome: 'pass' as const } : record)
  const total = scoreGroup(confirmed, planned)
  const policy = suite.policy
  const incomplete: string[] = []
  const rejects: string[] = []
  const provisional: string[] = []
  const infraErrors = records.filter(record => record.outcome === 'infra_error').length
  const missingExecutions = expected - records.length
  const unknownRate = confirmed.filter(record => record.outcome === 'unknown').length / expected
  const trustedUnknownRate = confirmed.filter(record => record.outcome === 'unknown' && !untrusted(record)).length / expected

  const critical = new Set(cases.filter(entry => entry.meta.critical).map(caseKey))
  const criticalFailures = [...new Set(possible.filter(
    record => record.outcome !== 'pass' && record.outcome !== 'infra_error' && critical.has(observedKey(record)),
  ).map(observedKey))].sort()
  if (missingExecutions > 0) incomplete.push('missing-executions')
  if (infraErrors > 0) incomplete.push('infra-errors')
  if (records.some(record => record.reason === 'judge-pending')) incomplete.push('judge-pending')
  if (criticalFailures.length > 0) rejects.push('critical-failure')
  if (!meetsFloor(scoreGroup(possible, planned), policy.total)) rejects.push('below-total-floor')
  const families = [...new Set(cases.map(entry => entry.meta.family))].sort().map(family => {
    const familyCases = cases.filter(entry => entry.meta.family === family)
    const familyKeys = new Set(familyCases.map(caseKey))
    const familyPlan = planned.filter(entry => familyKeys.has(entry.caseKey))
    const floor = policy.families.find(entry => entry.family === family)
    if (floor && !meetsFloor(scoreGroup(possible.filter(record => familyKeys.has(observedKey(record))), familyPlan), floor)) {
      rejects.push('below-family-floor:' + family)
    }
    return { family, ...scoreGroup(confirmed.filter(record => familyKeys.has(observedKey(record))), familyPlan) }
  })
  if (trustedUnknownRate > policy.maxUnknownRate) rejects.push('too-many-unknown')
  if (policy.status !== 'approved') provisional.push('policy-draft')
  if (cases.some(entry => entry.meta.status !== 'approved')) provisional.push('draft-cases')
  if (judged.size > 0 && !context.judgeCalibrated) provisional.push('judge-uncalibrated')
  if (split === 'dev') provisional.push('dev-split')
  const stabilized = new Map<string, number>()
  for (const record of confirmed) {
    if (record.outcome === 'pass') {
      const key = observedKey(record)
      stabilized.set(key, (stabilized.get(key) ?? 0) + 1)
    }
  }

  return deepFreeze({
    variantKey: variant.key, split, total, families, unknownRate, infraErrors, missingExecutions, criticalFailures,
    unstableCases: [...stabilized].filter(([, passes]) => passes < policy.repetitions).map(([key]) => key).sort(),
    cost: summarizeCost(confirmed, executions, variant.pricing),
    meanWallMs: records.length === 0 ? 0 : records.reduce((total, record) => total + record.wallMs, 0) / records.length,
    status: incomplete.length > 0 ? 'incomplete' : rejects.length > 0 ? 'rejected' :
      provisional.length > 0 ? 'provisional' : 'eligible',
    reasons: [...incomplete, ...rejects, ...provisional],
    comparisonDigest: hashValue({
      split, suiteHash: context.suiteHash, policyHash: context.policyHash, hostDigest: context.hostDigest,
      profileDigest: context.profileDigest, evaluatorFingerprint: context.evaluatorFingerprint,
      judgeFingerprint: context.judgeFingerprint ?? null, judgeCalibrated: context.judgeCalibrated,
      subjectDigest: context.subjectDigest,
    }),
    uncalibratedJudgements,
  })
}

export function selectVariant(reports: readonly ComparableReport[]): Selection {
  if (new Set(reports.map(report => report.comparisonDigest)).size > 1) {
    return deepFreeze({ status: 'incomparable', reasons: ['different-comparison-contexts'] })
  }
  const eligible = reports.filter(report => report.status === 'eligible')
  const priced = eligible.flatMap(report => report.cost.perCompleted === null ? [] : [{ report, cost: report.cost.perCompleted }])
  if (eligible.length === 0) {
    if (reports.length === 0) return deepFreeze({ status: 'incomparable', reasons: ['no-evidence'] })
    if (reports.every(report => report.status === 'rejected')) {
      return deepFreeze({ status: 'none', reasons: ['no-variant-meets-floor-policy'] })
    }
    return deepFreeze({ status: 'incomparable', reasons: ['no-eligible-variant-with-complete-evidence'] })
  }
  const hasReportedCost = eligible.some(report => report.cost.basis === 'reported')
  const incompatibleCostBasis = eligible.some(report => report.cost.basis === 'mixed') ||
    (hasReportedCost && eligible.some(report => report.cost.basis !== 'reported'))
  if (priced.length !== eligible.length || new Set(eligible.map(report => report.cost.unit)).size !== 1 ||
      incompatibleCostBasis || reports.some(report => report.status === 'incomplete' || report.status === 'provisional')) {
    return deepFreeze({ status: 'incomparable', reasons: ['comparison-missing-equivalent-cost-or-accuracy-evidence'] })
  }
  const minimum = Math.min(...priced.map(entry => entry.cost))
  const lowest = priced.filter(entry => Math.abs(entry.cost - minimum) <= 1e-9 * Math.max(entry.cost, minimum))
  const [winner] = lowest.sort((left, right) => {
    const difference = right.report.total.rate - left.report.total.rate
    if (difference !== 0) return difference
    return left.report.variantKey < right.report.variantKey ? -1 : left.report.variantKey > right.report.variantKey ? 1 : 0
  })
  if (!winner) throw new Error('Eligible variants did not produce a finite minimum cost')
  return deepFreeze({
    status: 'selected', variantKey: winner.report.variantKey,
    reasons: [lowest.length === 1 ? 'lowest-cost-per-completed-task' : 'cost-tie-resolved-by-accuracy-then-key'],
  })
}
