import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { evaluateSmoke } from '../evals/smoke.ts'
import { summarizeCost } from '../evals/cost.ts'
import { makeReceipt, verifyReceipt } from '../evals/receipt.ts'
import { runContextDigest } from '../evals/runner.ts'
import { FileArtifactStore, SqliteEvalRunStore } from '../evals/run-store.ts'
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

/** Report the draft dev transport check without issuing a release-gate receipt. */
export function writeSmokeExecutionReport(config: EvalConfig, prepared: PreparedEvaluation, includeText: boolean) {
  const store = new SqliteEvalRunStore(join(prepared.root, 'evals.sqlite'))
  try {
    store.assertRun(config.runId, runContextDigest(prepared.context))
    const cases = prepared.suite.cases.filter(entry => entry.meta.split === 'dev' && entry.meta.smoke)
    if (cases.length === 0) throw new Error('No dev smoke cases to report')
    const artifacts = new FileArtifactStore(join(prepared.root, 'artifacts'))
    const results = config.variants.map(variant => {
      const keys = cases.map(({ meta }) => ({
        runId: config.runId, variantKey: variant.key, taskId: meta.taskId, taskVersion: meta.taskVersion, repetition: 1,
      }))
      const observed = keys.map(key => store.get(key))
      const rows = observed.flatMap(row => row === null ? [] : [row])
      const details = cases.map(({ meta, task }, index) => {
        const row = observed[index]
        const artifact = row?.artifactHash ? artifacts.get(row.artifactHash) : null
        if (row?.artifactHash && !artifact) throw new Error('Missing smoke artifact: ' + meta.taskId)
        return {
          taskId: meta.taskId, version: meta.taskVersion, attempted: row != null,
          turnCompleted: artifact !== null && (row?.cost.modelCalls ?? 0) > 0,
          responded: Boolean(artifact?.text?.trim() || Object.keys(artifact?.files ?? {}).length || artifact?.git?.diff),
          outcome: row?.outcome ?? null, reason: row?.reason ?? null,
          tokens: row?.cost.total ?? null, usage: row?.usage ?? null, artifactHash: row?.artifactHash ?? null,
          ...(includeText ? { task: task.manifest.input.instructions ?? null, response: artifact?.text ?? null,
            ...(artifact?.files ? { files: artifact.files } : {}) } : {}),
        }
      })
      const summary = {
        variant: variant.key, provider: variant.provider, model: variant.model, planned: cases.length,
        attempted: rows.length, turnsCompleted: details.filter(entry => entry.turnCompleted).length,
        responded: details.filter(entry => entry.responded).length,
        passed: rows.filter(row => row.outcome === 'pass').length,
        modelCalls: rows.reduce((sum, row) => sum + row.cost.modelCalls, 0),
        tokens: rows.reduce((sum, row) => sum + row.cost.total, 0),
        cost: summarizeCost(rows, keys, variant.pricing),
      }
      return { summary, details }
    })
    const summary = results.map(result => result.summary)
    const base = join(prepared.root, 'reports', config.runId + '-dev-smoke')
    const json = base + '.json', markdown = base + '.md'
    atomicallyWrite(json, JSON.stringify({
      format: 'alaira-smoke-execution-report', version: 1, identity: prepared.context,
      host: config.host.kind, results,
    }, null, 2) + '\n')
    atomicallyWrite(markdown, ['# Comprobación de ejecución dev smoke', '',
      'Este informe no aprueba el modelo ni sustituye el comprobante de lanzamiento.', '',
      ...summary.map(item => '- ' + item.variant + ': ' + item.attempted + '/' + item.planned + ' intentadas, '
        + item.turnsCompleted + '/' + item.planned + ' turnos terminados, '
        + item.responded + '/' + item.planned + ' con respuesta o archivos, ' + item.passed + '/' + item.planned
        + ' aprobadas por el verificador, ' + item.tokens + ' tokens; costo complete: ' + item.cost.complete + '.'),
      '', 'El JSON contiene el detalle por tarea. Las tarifas estimadas no equivalen a la factura del proveedor.', '',
    ].join('\n'))
    return { summary, json, markdown }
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
