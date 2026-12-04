import { exactMcNemarTest } from '../protocol/stats.ts'
import { hashValue } from '../tasks/canonical.ts'
import { deepFreeze } from '../util.ts'
import { decideVariant, selectVariant, type ComparableReport } from './decide.ts'
import type { EvalSplit, ExecutionRecord, ProductSuite, RunContext, Variant } from './types.ts'

function majorityWins(records: readonly ExecutionRecord[], repetitions: number): ReadonlySet<string> {
  const counts = new Map<string, number>()
  for (const record of records) {
    if (record.outcome !== 'pass') continue
    const key = record.key.taskId + '@' + record.key.taskVersion
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return new Set([...counts.entries()].filter(([, count]) => count > repetitions / 2).map(([key]) => key))
}

function publicVariant(report: ComparableReport) {
  const { criticalFailures, unstableCases, ...aggregate } = report
  return report.split === 'dev' ? report : {
    ...aggregate, criticalFailures: criticalFailures.length, unstableCases: unstableCases.length,
  }
}

export function productReport(
  suite: ProductSuite, split: EvalSplit, variants: readonly Variant[],
  records: readonly ExecutionRecord[], context: RunContext, testQueries: number,
) {
  const cases = suite.cases.filter(entry => entry.meta.split === split)
  const caseKeys = new Set(cases.map(entry => entry.meta.taskId + '@' + entry.meta.taskVersion))
  const splitRecords = records.filter(record => caseKeys.has(record.key.taskId + '@' + record.key.taskVersion))
  const data = variants.map(variant => {
    const rows = splitRecords.filter(record => record.key.variantKey === variant.key)
    return { variant, rows, report: decideVariant(suite, split, variant, rows, context) }
  })
  const counts = new Set(variants.map(variant => variant.key))
  if (counts.size !== variants.length || splitRecords.some(record => !counts.has(record.key.variantKey))) {
    throw new Error('Reports require unique evidence-bound variants')
  }
  const pairs = []
  for (const [index, left] of data.entries()) {
    for (const right of data.slice(index + 1)) {
      if (left.report.status === 'incomplete' || right.report.status === 'incomplete' ||
          left.report.uncalibratedJudgements || right.report.uncalibratedJudgements) continue
      const a = majorityWins(left.rows, suite.policy.repetitions)
      const b = majorityWins(right.rows, suite.policy.repetitions)
      pairs.push({
        left: left.variant.key, right: right.variant.key, ...exactMcNemarTest([...caseKeys].map(key => ({
          taskId: key, baseline: a.has(key) ? 1 : 0, treatment: b.has(key) ? 1 : 0,
        }))),
      })
    }
  }

  return deepFreeze({
    format: 'alaira-product-report', version: 1, split, identity: context,
    testQueries, policy: suite.policy,
    evidenceDigest: hashValue(splitRecords),
    ...(split === 'dev' ? { devEvidence: splitRecords.map(row => ({
      variantKey: row.key.variantKey, taskId: row.key.taskId, version: row.key.taskVersion,
      repetition: row.key.repetition, outcome: row.outcome, reason: row.reason, failedChecks: row.failedChecks,
    })) } : {}),
    variants: data.map(({ variant, report, rows }) => ({
      model: variant.model, provider: variant.provider, pricing: variant.pricing, ...publicVariant(report),
      judgeUsage: rows.reduce((total, row) => row.judgeCost ? ({
        totalTokens: total.totalTokens + row.judgeCost.total,
        calls: total.calls + row.judgeCost.modelCalls,
        complete: total.complete && row.judgeCost.complete,
      }) : total, { totalTokens: 0, calls: 0, complete: true }),
    })),
    selection: selectVariant(data.map(entry => entry.report)),
    pairedMcNemarInformative: pairs,
    limitations: [
      'wilson-95-over-case-fractions-approximate-with-repetitions',
      'seconds-as-local-cost-proxy-when-no-hourly-rate',
      'test-outcomes-not-used-for-prompt-tuning',
      ...(context.subjectDigest === '0'.repeat(64) ? ['unbound-subject'] : []),
      ...(testQueries >= 5 ? ['test-overused'] : []),
    ],
  })
}

export type ProductReport = ReturnType<typeof productReport>

function cell(value: string): string {
  return value.replace(/[&<>\\|]/g, character => '&#' + character.charCodeAt(0) + ';').replace(/\r\n|\r|\n/g, ' ')
}
function percentage(value: number): string {
  return (100 * value).toFixed(2) + '%'
}

export function renderReportMarkdown(report: ProductReport): string {
  const lines = [
    '# Evaluación de producto · ' + report.split,
    '',
    'Corrida `' + cell(report.identity.runId) + '`. Evidencia `' + report.evidenceDigest + '`.',
    '',
    '| Variante | Modelo | Precisión | IC 95 % | Costo por ejecución aprobada | Tiempo medio | Estado |',
    '|---|---|---:|---:|---:|---:|---|',
  ]
  for (const variant of report.variants) {
    const interval = percentage(variant.total.interval.lower) + '–' + percentage(variant.total.interval.upper)
    const unit = cell(variant.cost.unit)
    const basis = variant.cost.basis === undefined ? '' : ' · ' + ({ reported: 'informado', estimated: 'estimado', mixed: 'mixto' } as const)[variant.cost.basis]
    const lowerBound = !variant.cost.complete &&
      (variant.cost.basis === 'reported' || variant.pricing.kind === 'local')
    const total = (lowerBound ? '≥ ' : '') + variant.cost.total.toPrecision(5) + ' ' + unit +
      ' total' + (variant.cost.complete ? '' : ' (incompleto)') + basis
    const cost = variant.cost.perCompleted === null ? 'Sin estimación' :
      variant.cost.perCompleted.toPrecision(5) + ' ' + unit
    lines.push('| ' + cell(variant.variantKey) + ' | ' + cell(variant.provider + '/' + variant.model) + ' | ' +
      percentage(variant.total.rate) + ' | ' + interval + ' | ' + cost + ' (' + total + ') | ' +
      (variant.meanWallMs / 1000).toFixed(2) + ' s | ' + variant.status + ' |')
  }
  lines.push('', 'Piso total ' + percentage(report.policy.total.floor) + ' (' + report.policy.total.mode + ').',
    'Decisión **' + (report.selection.variantKey ?? report.selection.status) + '**. ' + report.selection.reasons.join(', ') + '.',
    '', 'Los intervalos de Wilson usan el número de casos. Con repeticiones se aplican a las fracciones medias por caso.',
    'El costo incluye todas las ejecuciones y se divide entre ejecuciones aprobadas; las repeticiones cuentan por separado.',
    'Una variante local sin tarifa horaria se compara en segundos por ejecución aprobada.',
    'Consultas registradas del conjunto test: ' + report.testQueries + '.', '')
  if (!report.identity.judgeCalibrated) {
    lines.push('Juez sin calibración válida. Sus veredictos no contribuyen a la decisión.', '')
  }
  for (const variant of report.variants) {
    lines.push('## ' + cell(variant.variantKey), '', 'Motivos: ' + (variant.reasons.join(', ') || 'elegible') + '.',
      'Desconocidas: ' + percentage(variant.unknownRate) + '. Faltantes: ' + variant.missingExecutions +
      '. Fallos de infraestructura: ' + variant.infraErrors + '.', '')
    for (const group of variant.families) {
      lines.push('- ' + group.family + ' · ' + percentage(group.rate) + ' de ' + group.cases + ' casos. IC 95 % ' +
        percentage(group.interval.lower) + '–' + percentage(group.interval.upper) + '.')
    }
    lines.push('')
    if (report.devEvidence) {
      for (const row of report.devEvidence.filter(entry => entry.variantKey === variant.variantKey)) {
        lines.push('- ' + cell(row.taskId + '@' + row.version) + ' · repetición ' + row.repetition + ' · ' +
          cell(row.outcome + ' (' + row.reason + ')') + '.')
      }
      lines.push('')
    }
  }
  if (report.pairedMcNemarInformative.length > 0) {
    lines.push('## Comparaciones pareadas', '', 'McNemar exacto informativo por mayoría estricta de repeticiones.', '')
    for (const pair of report.pairedMcNemarInformative) {
      lines.push('- ' + cell(pair.left + ' / ' + pair.right) + ' · p = ' + pair.pValue.toPrecision(4) + '.')
    }
    lines.push('')
  }
  if (report.testQueries >= 5) lines.push('Advertencia: el conjunto test se consultó cinco veces o más.', '')
  return lines.join('\n')
}
