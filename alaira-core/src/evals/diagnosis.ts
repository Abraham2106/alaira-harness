import { deepFreeze } from '../util.ts'
import { FAMILIES, type Family, type ProductCase, type ProductSuite } from './types.ts'
import type { ExecutionRecord } from './types.ts'

export interface DiagnosisGroup {
  readonly family: Family
  readonly category: ProductCase['meta']['category']
  readonly reason: string
  readonly failedChecks: readonly string[]
  readonly executions: number
  readonly cases: readonly string[]
}

export type CaseChangeDirection = 'improved' | 'worsened' | 'unchanged'

export interface CaseComparison {
  readonly caseKey: string
  readonly family: Family
  readonly category: ProductCase['meta']['category']
  readonly previousPassRate: number
  readonly currentPassRate: number
  readonly previousExecutions: number
  readonly currentExecutions: number
  readonly direction: CaseChangeDirection
}

export interface Diagnosis {
  /** Non-pass dev observations grouped by family, category, reason and failed checks. */
  readonly groups: readonly DiagnosisGroup[]
  /** Comparisons for dev cases observed in both runs, sorted by case key. */
  readonly comparisons: readonly CaseComparison[]
  readonly worsening: readonly CaseComparison[]
  readonly improving: readonly CaseComparison[]
  readonly hypothesisTemplate: string
}

export interface EscalationOptions {
  readonly rounds: number
  readonly minGain: number
  readonly floor: number
}

const HYPOTHESIS_TEMPLATE = 'Si [cambio] para [grupo], esperamos [efecto medible] porque [evidencia observada].'
const CATEGORY_ORDER = Object.freeze({ typical: 0, edge: 1, abstain: 2 })
const FAMILY_ORDER = new Map<Family, number>(FAMILIES.map((family, index) => [family, index] as const))

/** Produce deterministic, dev-only failure groups and optional per-case run comparisons. */
export function diagnose(
  suite: ProductSuite,
  records: readonly ExecutionRecord[],
  previousRecords: readonly ExecutionRecord[] = [],
): Diagnosis {
  const devCases = suite.cases.filter(productCase => productCase.meta.split === 'dev')
  const byTaskKey = new Map(devCases.map(productCase => [taskKey(productCase.meta.taskId, productCase.meta.taskVersion), productCase]))
  const groups = groupFailures(records, byTaskKey)
  const comparisons = compareCases(records, previousRecords, byTaskKey)
  return deepFreeze({
    groups,
    comparisons,
    worsening: comparisons.filter(comparison => comparison.direction === 'worsened'),
    improving: comparisons.filter(comparison => comparison.direction === 'improved'),
    hypothesisTemplate: HYPOTHESIS_TEMPLATE,
  })
}

/** Determine whether recent dev accuracy has plateaued below the configured floor. */
export function shouldEscalate(history: readonly number[], options: EscalationOptions): boolean {
  const { rounds, minGain, floor } = options
  if (!Number.isSafeInteger(rounds) || rounds < 1) throw new RangeError('rounds must be a positive safe integer')
  if (!Number.isFinite(minGain) || minGain < 0) throw new RangeError('minGain must be finite and nonnegative')
  if (!Number.isFinite(floor) || floor < 0 || floor > 1) throw new RangeError('floor must be in [0, 1]')
  if (history.some(rate => !Number.isFinite(rate) || rate < 0 || rate > 1)) {
    throw new RangeError('history rates must be in [0, 1]')
  }
  if (history.length < rounds + 1) return false

  const recentStart = history.length - rounds
  const previous = history.slice(0, recentStart)
  const recent = history.slice(recentStart)
  const last = history.at(-1)
  if (last === undefined || last >= floor) return false
  return Math.max(...recent) - Math.max(...previous) < minGain
}

function groupFailures(
  records: readonly ExecutionRecord[],
  byTaskKey: ReadonlyMap<string, ProductCase>,
): DiagnosisGroup[] {
  const grouped = new Map<string, {
    family: Family
    category: ProductCase['meta']['category']
    reason: string
    failedChecks: string[]
    executions: number
    cases: Set<string>
  }>()

  for (const record of records) {
    if (record.outcome === 'pass') continue
    const productCase = byTaskKey.get(taskKey(record.key.taskId, record.key.taskVersion))
    if (productCase === undefined) continue
    const failedChecks = [...new Set(record.failedChecks)].sort(compareText)
    const groupKey = JSON.stringify([
      productCase.meta.family, productCase.meta.category, record.reason, failedChecks,
    ])
    let group = grouped.get(groupKey)
    if (group === undefined) {
      group = {
        family: productCase.meta.family,
        category: productCase.meta.category,
        reason: record.reason,
        failedChecks,
        executions: 0,
        cases: new Set(),
      }
      grouped.set(groupKey, group)
    }
    group.executions++
    group.cases.add(taskKey(record.key.taskId, record.key.taskVersion))
  }

  return [...grouped.values()].map(group => ({
    ...group,
    cases: [...group.cases].sort(compareText),
  })).sort(compareGroups)
}

function compareCases(
  currentRecords: readonly ExecutionRecord[],
  previousRecords: readonly ExecutionRecord[],
  byTaskKey: ReadonlyMap<string, ProductCase>,
): CaseComparison[] {
  const current = ratesByCase(currentRecords, byTaskKey)
  const previous = ratesByCase(previousRecords, byTaskKey)
  const comparisons: CaseComparison[] = []
  for (const [caseKey, currentRate] of current) {
    const previousRate = previous.get(caseKey)
    const productCase = byTaskKey.get(caseKey)
    if (previousRate === undefined || productCase === undefined) continue
    comparisons.push({
      caseKey,
      family: productCase.meta.family,
      category: productCase.meta.category,
      previousPassRate: previousRate.rate,
      currentPassRate: currentRate.rate,
      previousExecutions: previousRate.executions,
      currentExecutions: currentRate.executions,
      direction: currentRate.rate > previousRate.rate ? 'improved'
        : currentRate.rate < previousRate.rate ? 'worsened' : 'unchanged',
    })
  }
  return comparisons.sort((a, b) => compareText(a.caseKey, b.caseKey))
}

function ratesByCase(
  records: readonly ExecutionRecord[],
  byTaskKey: ReadonlyMap<string, ProductCase>,
): Map<string, { rate: number, executions: number }> {
  const counts = new Map<string, { passed: number, executions: number }>()
  for (const record of records) {
    const key = taskKey(record.key.taskId, record.key.taskVersion)
    if (!byTaskKey.has(key)) continue
    let count = counts.get(key)
    if (count === undefined) {
      count = { passed: 0, executions: 0 }
      counts.set(key, count)
    }
    count.executions++
    if (record.outcome === 'pass') count.passed++
  }
  return new Map([...counts].map(([key, count]) => [key, {
    rate: count.passed / count.executions,
    executions: count.executions,
  }]))
}

function compareGroups(a: DiagnosisGroup, b: DiagnosisGroup): number {
  return b.executions - a.executions
    || (FAMILY_ORDER.get(a.family) ?? Number.MAX_SAFE_INTEGER) - (FAMILY_ORDER.get(b.family) ?? Number.MAX_SAFE_INTEGER)
    || CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category]
    || compareText(a.reason, b.reason)
    || compareText(JSON.stringify(a.failedChecks), JSON.stringify(b.failedChecks))
}

function taskKey(taskId: string, taskVersion: string): string {
  return `${taskId}@${taskVersion}`
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}
