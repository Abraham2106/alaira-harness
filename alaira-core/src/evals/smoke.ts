import { deepFreeze } from '../util.ts'
import type { ExecutionRecord, ProductCase, ProductSuite } from './types.ts'

export type SmokeDecision = 'pass' | 'fail'
export type SmokeFailureReason =
  | 'missing-executions'
  | 'critical-failures'
  | 'infra-errors'
  | 'judge-pending'
  | 'below-smoke-minimum'

export interface SmokeOptions {
  /** Whether the configured judge has a current passing calibration record. */
  readonly judgeCalibrated: boolean
}

/** Content-free summary for the fixed ten-case dev smoke; contains no case identifiers or answer text. */
export interface SmokeResult {
  readonly decision: SmokeDecision
  readonly planned: 10
  readonly executed: number
  readonly missingExecutions: number
  /** Passes that are safe to count; uncalibrated judged outcomes are excluded. */
  readonly passed: number
  readonly required: number
  readonly criticalFailures: number
  readonly infraErrors: number
  readonly judgePending: number
  readonly uncalibratedJudged: number
  readonly reasons: readonly SmokeFailureReason[]
}

const REQUIRED_SMOKE_CASES = 10

/** Evaluate only the fixed 10-case dev smoke at repetition 1. */
export function evaluateSmoke(
  suite: ProductSuite,
  records: readonly ExecutionRecord[],
  options: SmokeOptions,
): SmokeResult {
  const smokeCases = suite.cases.filter(productCase => productCase.meta.smoke)
  if (smokeCases.length !== REQUIRED_SMOKE_CASES
    || smokeCases.some(productCase => productCase.meta.split !== 'dev')) {
    throw new RangeError('smoke-requires-ten-dev-cases')
  }
  if (!Number.isSafeInteger(suite.policy.smokeMinPassed) || suite.policy.smokeMinPassed < 1
    || suite.policy.smokeMinPassed > REQUIRED_SMOKE_CASES) {
    throw new RangeError('smoke-minimum-invalid')
  }

  const byKey = new Map<string, ProductCase>()
  for (const productCase of smokeCases) {
    const key = taskKey(productCase.meta.taskId, productCase.meta.taskVersion)
    if (byKey.has(key)) throw new RangeError('smoke-duplicate-case')
    byKey.set(key, productCase)
  }

  const observed = new Map<string, ExecutionRecord>()
  for (const record of records) {
    const key = taskKey(record.key.taskId, record.key.taskVersion)
    if (!byKey.has(key)) throw new RangeError('smoke-record-outside-plan')
    if (record.key.repetition !== 1) throw new RangeError('smoke-repetition-must-be-one')
    if (observed.has(key)) throw new RangeError('smoke-duplicate-execution')
    observed.set(key, record)
  }

  let passed = 0
  let criticalFailures = 0
  let infraErrors = 0
  let judgePending = 0
  let uncalibratedJudged = 0
  for (const [key, productCase] of byKey) {
    const record = observed.get(key)
    if (record === undefined) {
      if (productCase.meta.critical) criticalFailures++
      continue
    }
    if (record.outcome === 'infra_error') infraErrors++
    if (record.reason === 'judge-pending') judgePending++

    const hasJudge = productCase.meta.judge !== undefined
    const judgedPassAllowed = !hasJudge || options.judgeCalibrated
    if (hasJudge && !options.judgeCalibrated) uncalibratedJudged++
    const judgeVerdictAllowsPass = !hasJudge || record.judge?.verdict === 'correct'
    const countsAsPass = record.outcome === 'pass' && judgedPassAllowed && judgeVerdictAllowsPass
    if (countsAsPass) passed++
    if (productCase.meta.critical && !countsAsPass) criticalFailures++
  }

  const missingExecutions = REQUIRED_SMOKE_CASES - observed.size
  const reasons: SmokeFailureReason[] = []
  if (missingExecutions > 0) reasons.push('missing-executions')
  if (criticalFailures > 0) reasons.push('critical-failures')
  if (infraErrors > 0) reasons.push('infra-errors')
  if (judgePending > 0) reasons.push('judge-pending')
  if (passed < suite.policy.smokeMinPassed) reasons.push('below-smoke-minimum')

  return deepFreeze({
    decision: reasons.length === 0 ? 'pass' : 'fail',
    planned: REQUIRED_SMOKE_CASES,
    executed: observed.size,
    missingExecutions,
    passed,
    required: suite.policy.smokeMinPassed,
    criticalFailures,
    infraErrors,
    judgePending,
    uncalibratedJudged,
    reasons,
  })
}

function taskKey(taskId: string, taskVersion: string): string {
  return `${taskId}@${taskVersion}`
}
