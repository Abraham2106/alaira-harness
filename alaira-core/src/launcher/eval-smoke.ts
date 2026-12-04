import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { evaluateSmoke } from '../evals/smoke.ts'
import { makeReceipt, verifyReceipt } from '../evals/receipt.ts'
import { runContextDigest } from '../evals/runner.ts'
import { SqliteEvalRunStore } from '../evals/run-store.ts'
import type { Variant } from '../evals/types.ts'
import { SYSTEM_CLOCK } from '../stores/system-clock.ts'
import { hashValue } from '../tasks/canonical.ts'
import { atomicallyWrite } from './eval-evidence.ts'
import type { EvalConfig } from './eval-config.ts'
import type { PreparedEvaluation } from './eval-compose.ts'

export function smokeVariant(config: EvalConfig, requested?: string): Variant {
  const key = requested ?? (config.variants.length === 1 ? config.variants[0]?.key : undefined)
  const variant = config.variants.find(entry => entry.key === key)
  if (!variant) throw new Error('Select a configured --variant for the smoke evidence')
  return variant
}

export function smokeEvidence(prepared: PreparedEvaluation, variant: Variant, runId: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(runId)) throw new Error('Invalid smoke run identity')
  const store = new SqliteEvalRunStore(join(prepared.root, 'evals.sqlite'))
  try {
    const context = { ...prepared.context, runId }
    store.assertRun(runId, runContextDigest(context))
    const selected = prepared.suite.cases.filter(entry => entry.meta.smoke && entry.meta.split === 'dev')
    const keys = new Set(selected.map(entry => entry.meta.taskId + '@' + entry.meta.taskVersion))
    const rows = store.list(runId).filter(row => row.key.variantKey === variant.key && row.key.repetition === 1 &&
      keys.has(row.key.taskId + '@' + row.key.taskVersion))
    return {
      rows, result: evaluateSmoke(prepared.suite, rows, { judgeCalibrated: context.judgeCalibrated }),
      digest: hashValue({ context, variant, rows }),
    }
  } finally { store.close() }
}

export function issueSmokeReceipt(
  config: EvalConfig, prepared: PreparedEvaluation, requested?: string, confirmation?: string,
) {
  const variant = smokeVariant(config, requested)
  if (!prepared.subject || prepared.context.subjectDigest === '0'.repeat(64)) throw new Error('RECEIPT_UNBOUND')
  if (prepared.suite.policy.status !== 'approved' || prepared.suite.cases.some(entry => entry.meta.smoke && entry.meta.status !== 'approved')) {
    throw new Error('Smoke receipts require an approved policy and smoke cases')
  }
  const initial = smokeEvidence(prepared, variant, config.runId)
  const attempts = [initial]
  if (confirmation) {
    if (confirmation === config.runId || initial.result.decision !== 'fail' || initial.result.criticalFailures !== 0) {
      throw new Error('A distinct confirmation is permitted only after a noncritical smoke failure')
    }
    attempts.push(smokeEvidence(prepared, variant, confirmation))
  }
  const deciding = attempts.at(-1)!.result
  const receipt = makeReceipt({
    createdAt: SYSTEM_CLOCK.now(), coreCommit: prepared.subject.commit, context: prepared.context,
    provider: variant.provider, model: variant.model, variantKey: variant.key,
    passed: deciding.passed, required: deciding.required, criticalFailures: deciding.criticalFailures,
    infraErrors: deciding.infraErrors, missing: deciding.missingExecutions,
    pending: deciding.judgePending, runs: attempts.map(entry => entry.digest),
  })
  const path = join(prepared.root, 'receipts', config.runId + '-' + variant.key + '.json')
  atomicallyWrite(path, JSON.stringify(receipt, null, 2) + '\n')
  return { receipt, path }
}

export function verifySmokeReceipt(path: string, config: EvalConfig, prepared: PreparedEvaluation) {
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'))
  // The runner's config fixes the allowed variant identities, including estimator settings.
  const key = typeof raw === 'object' && raw !== null && 'variantKey' in raw ? raw.variantKey : undefined
  if (typeof key !== 'string') throw new Error('RECEIPT_VARIANT')
  const variant = smokeVariant(config, key)
  return verifyReceipt(raw, prepared.context, variant, prepared.suite.policy.status === 'approved' &&
    prepared.suite.cases.every(entry => !entry.meta.smoke || entry.meta.status === 'approved'),
  prepared.suite.policy.smokeMinPassed, SYSTEM_CLOCK.now())
}
