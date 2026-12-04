import { join } from 'node:path'
import { assessDrift, type DriftPoint } from '../evals/drift.ts'
import { SqliteDriftStore } from '../evals/drift-store.ts'
import { hashValue } from '../tasks/canonical.ts'
import { atomicallyWrite } from './eval-evidence.ts'
import type { EvalConfig } from './eval-config.ts'
import type { PreparedEvaluation } from './eval-compose.ts'
import { smokeEvidence, smokeVariant } from './eval-smoke.ts'

/** Fixed-night canary. Population and judge identity are held constant across model/profile changes. */
export function recordCanary(prepared: PreparedEvaluation, config: EvalConfig, date: string, runId: string, variantKey?: string) {
  const variant = smokeVariant(config, variantKey)
  const evidence = smokeEvidence(prepared, variant, runId)
  const { result, rows } = evidence
  const pending = rows.filter(row => row.reason === 'judge-pending').length
  if (pending || result.infraErrors > 0 || result.missingExecutions > 0) {
    throw new Error('Canary requires complete evidence with no pending judgements or infrastructure failures')
  }
  const unknown = rows.filter(row => row.outcome === 'unknown' ||
    (!prepared.context.judgeCalibrated && row.judge !== undefined)).length
  const point: DriftPoint = {
    date, series: 'canary', passed: result.passed, graded: result.executed,
    unknown, contextDigest: hashValue({
      series: 'canary', suite: prepared.suite.suiteHash, policy: prepared.suite.policyHash,
      judge: prepared.context.judgeFingerprint ?? null, calibrated: prepared.context.judgeCalibrated,
      variantKey: variant.key,
    }),
    modelDigest: hashValue({ model: variant.model, provider: variant.provider, host: prepared.context.hostDigest }),
    profileDigest: prepared.context.profileDigest,
  }
  const database = new SqliteDriftStore(join(prepared.root, 'drift.sqlite'))
  try {
    const assessment = assessDrift(database.list('canary'), point)
    const inserted = assessment.status !== 'insufficient-sample' && database.put(point, evidence.digest)
    const report = {
      point, evidenceDigest: evidence.digest, assessment, inserted,
      emitted: inserted && assessment.alerts.length > 0,
    }
    const path = join(prepared.root, 'reports', 'drift-canary-' + point.date + '.json')
    atomicallyWrite(path, JSON.stringify(report, null, 2) + '\n')
    return { ...report, path }
  } finally { database.close() }
}
