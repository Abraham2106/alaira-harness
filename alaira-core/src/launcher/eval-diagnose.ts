import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { diagnose } from '../evals/diagnosis.ts'
import { SqliteEvalRunStore } from '../evals/run-store.ts'
import { hashValue, isRecord } from '../tasks/canonical.ts'
import { runContextDigest } from '../evals/runner.ts'
import type { EvalConfig } from './eval-config.ts'
import type { PreparedEvaluation } from './eval-compose.ts'

export function developmentDiagnosis(
  config: EvalConfig, prepared: PreparedEvaluation, requestedVariant?: string, previous?: string,
) {
  const variant = requestedVariant ?? (config.variants.length === 1 ? config.variants[0]?.key : undefined)
  if (!variant || !config.variants.some(item => item.key === variant)) throw new Error('Diagnose needs a valid --variant')
  const store = new SqliteEvalRunStore(join(prepared.root, 'evals.sqlite'))
  try {
    store.assertRun(config.runId, runContextDigest(prepared.context))
    const current = store.list(config.runId).filter(record => record.key.variantKey === variant)
    let prior: ReturnType<typeof store.list> = []
    if (previous) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(previous) || previous === config.runId) {
        throw new Error('Specify a different, valid --previous-run')
      }
      const report: unknown = JSON.parse(readFileSync(join(prepared.root, 'reports', previous + '-dev.json'), 'utf8'))
      if (!isRecord(report) || !isRecord(report.identity) || report.split !== 'dev') {
        throw new Error('Previous run needs a development report')
      }
      if (report.identity.hostDigest !== prepared.context.hostDigest ||
          report.identity.suiteHash !== prepared.context.suiteHash ||
          report.identity.policyHash !== prepared.context.policyHash ||
          report.identity.evaluatorFingerprint !== prepared.context.evaluatorFingerprint) {
        throw new Error('Diagnosis requires identical cases, variant configuration and evaluator')
      }
      store.assertRun(previous, hashValue({ ...report.identity, judgeCalibrated: false }))
      prior = store.list(previous).filter(record => record.key.variantKey === variant)
    }
    return { variant, runId: config.runId, previous: previous ?? null, ...diagnose(prepared.suite, current, prior) }
  } finally { store.close() }
}
