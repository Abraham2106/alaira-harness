/** Strict content-free sealed receipt decoding at the durable JSON boundary. */
import { isRecord } from './canonical.ts'
import { normalizeCampaignModelIdentity } from './model-identity.ts'
import { isCompleteModelTokenCost, type ModelTokenCost } from './model-token-cost.ts'
import type { SealedCheckpointFailureReceipt, SealedCheckpointResult } from './sealed-runner.ts'

function record(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!isRecord(value) || Object.keys(value).some(key => !keys.includes(key))) throw new Error('sealed-receipt: invalid fields')
  return value
}

function sha(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw new Error('sealed-receipt: invalid digest')
  return value
}

function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('sealed-receipt: invalid count')
  return value
}

function parseTokenCost(value: unknown): ModelTokenCost {
  const row = record(value, ['unit', 'total', 'modelCalls', 'complete'])
  if (row.unit !== 'tokens' || typeof row.complete !== 'boolean') throw new Error('sealed-receipt: invalid token cost')
  const cost = { unit: 'tokens' as const, total: integer(row.total), modelCalls: integer(row.modelCalls), complete: row.complete }
  if (cost.complete && !isCompleteModelTokenCost(cost)) throw new Error('sealed-receipt: inconsistent complete token cost')
  return cost
}

function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('sealed-receipt: invalid metric')
  return value
}

/**
 * Decode a completed checkpoint, deriving scores/counts again from its bounded observations.
 * @param text Stored host-authored receipt; failed, interrupted and historical aggregate-only receipts refuse automatic decisions.
 * @returns Validated numeric result and identities, without task or model text.
 */
export function parseSealedCheckpointReceipt(text: string): SealedCheckpointResult {
  const envelope = record(JSON.parse(text), ['status', 'result'])
  if (envelope.status !== 'completed') throw new Error('sealed-receipt: checkpoint did not complete')
  const row = record(envelope.result, [
    'checkpointId', 'taskRefDigest', 'profileDigest', 'metrics', 'cost', 'executions', 'comparison', 'outcomes',
    'driverVersion', 'driverFingerprint',
  ])
  if (typeof row.checkpointId !== 'string' || !/^[A-Za-z0-9_.-]{1,200}$/.test(row.checkpointId)) {
    throw new Error('sealed-receipt: invalid checkpoint id')
  }
  if (typeof row.driverVersion !== 'string' || row.driverVersion.length < 1 || row.driverVersion.length > 200) {
    throw new Error('sealed-receipt: invalid driver version')
  }
  const metrics = record(row.metrics, ['meanP', 'cost', 'violations'])
  const cost = parseTokenCost(row.cost)
  const executions = record(row.executions, ['required', 'completed', 'withinLimits', 'errorOrUnsupported'])
  const comparison = record(row.comparison, ['planDigest', 'modelDigest', 'nativeModelIdentity', 'evaluatorDigest'])
  if (!Array.isArray(row.outcomes) || row.outcomes.length === 0) throw new Error('sealed-receipt: no per-execution observations')
  let completed = 0, passes = 0
  const outcomes = row.outcomes.map((value: unknown, index: number): SealedCheckpointResult['outcomes'][number] => {
    const outcome = record(value, ['repetition', 'status', 'score'])
    const status = outcome.status
    if (status !== 'pass' && status !== 'fail' && status !== 'error' && status !== 'unsupported') {
      throw new Error('sealed-receipt: invalid execution status')
    }
    if (outcome.repetition !== index + 1 || outcome.score !== (status === 'pass' ? 1 : 0)) {
      throw new Error('sealed-receipt: execution score or order differs')
    }
    if (status === 'pass' || status === 'fail') completed++
    if (status === 'pass') passes++
    return { repetition: index + 1, status, score: status === 'pass' ? 1 as const : 0 as const }
  })
  const result: SealedCheckpointResult = {
    checkpointId: row.checkpointId, taskRefDigest: sha(row.taskRefDigest),
    driverVersion: row.driverVersion, driverFingerprint: sha(row.driverFingerprint),
    ...(row.profileDigest === undefined ? {} : { profileDigest: sha(row.profileDigest) }),
    metrics: { meanP: number(metrics.meanP), cost: number(metrics.cost), violations: integer(metrics.violations) },
    cost,
    executions: { required: integer(executions.required), completed: integer(executions.completed),
      withinLimits: integer(executions.withinLimits), errorOrUnsupported: integer(executions.errorOrUnsupported) },
    comparison: {
      planDigest: sha(comparison.planDigest),
      modelDigest: sha(comparison.modelDigest),
      nativeModelIdentity: normalizeCampaignModelIdentity(comparison.nativeModelIdentity),
      evaluatorDigest: sha(comparison.evaluatorDigest),
    },
    outcomes,
  }
  if (result.executions.required !== outcomes.length || result.executions.completed !== completed
    || result.executions.withinLimits !== completed || result.executions.errorOrUnsupported !== outcomes.length - completed
    || result.metrics.meanP !== passes / outcomes.length
    || result.metrics.cost !== result.cost.total / outcomes.length) {
    throw new Error('sealed-receipt: aggregate differs from execution observations')
  }
  return result
}

/** Decode content-free failure evidence for a consumed query without treating it as a decision result. */
export function parseSealedCheckpointFailureReceipt(text: string): SealedCheckpointFailureReceipt {
  const envelope = record(JSON.parse(text), ['status', 'failure'])
  if (envelope.status !== 'failed') throw new Error('sealed-receipt: checkpoint did not fail')
  const row = record(envelope.failure, [
    'checkpointId', 'taskRefDigest', 'profileDigest', 'cost', 'executions', 'comparison', 'driverVersion',
    'driverFingerprint', 'outcomes', 'failureCode', 'interruptedAt',
  ])
  if (typeof row.checkpointId !== 'string' || !/^[A-Za-z0-9_.-]{1,200}$/.test(row.checkpointId)) {
    throw new Error('sealed-receipt: invalid checkpoint id')
  }
  if (typeof row.driverVersion !== 'string' || row.driverVersion.length < 1 || row.driverVersion.length > 200) {
    throw new Error('sealed-receipt: invalid driver version')
  }
  const failureCodes = new Set([
    'BACKEND_DRIFT', 'INVALID_REPETITIONS', 'CAMPAIGN_INCOMPLETE',
    'SEALED_BUDGET', 'SEALED_CHECKPOINT', 'VISIBILITY_DENIED', 'EVALUATION_FAILED',
  ])
  if (typeof row.failureCode !== 'string' || !failureCodes.has(row.failureCode)) {
    throw new Error('sealed-receipt: invalid failure code')
  }
  const cost = parseTokenCost(row.cost)
  const executions = record(row.executions, ['required', 'completed', 'withinLimits', 'errorOrUnsupported'])
  const required = integer(executions.required)
  const completed = integer(executions.completed)
  const withinLimits = integer(executions.withinLimits)
  const errorOrUnsupported = integer(executions.errorOrUnsupported)
  if (required < 1) throw new Error('sealed-receipt: invalid required count')
  const comparison = record(row.comparison, ['planDigest', 'modelDigest', 'nativeModelIdentity', 'evaluatorDigest'])
  if (!Array.isArray(row.outcomes) || row.outcomes.length > required) {
    throw new Error('sealed-receipt: invalid partial observations')
  }
  let observedCompleted = 0
  const outcomes = row.outcomes.map((value: unknown, index: number): SealedCheckpointFailureReceipt['outcomes'][number] => {
    const outcome = record(value, ['repetition', 'status', 'score'])
    const status = outcome.status
    if (status !== 'pass' && status !== 'fail' && status !== 'error' && status !== 'unsupported') {
      throw new Error('sealed-receipt: invalid execution status')
    }
    if (outcome.repetition !== index + 1 || outcome.score !== (status === 'pass' ? 1 : 0)) {
      throw new Error('sealed-receipt: execution score or order differs')
    }
    if (status === 'pass' || status === 'fail') observedCompleted++
    return { repetition: index + 1, status, score: status === 'pass' ? 1 as const : 0 as const }
  })
  const observedIncomplete = outcomes.length - observedCompleted
  const interruptedAt = row.interruptedAt === undefined ? undefined : integer(row.interruptedAt)
  if (completed !== observedCompleted || withinLimits !== observedCompleted || errorOrUnsupported !== observedIncomplete
    || outcomes.length !== completed + errorOrUnsupported
    || (interruptedAt !== undefined && (interruptedAt < 1 || interruptedAt !== outcomes.length
      || outcomes.at(-1)?.status !== 'error'))) {
    throw new Error('sealed-receipt: partial counts differ from execution observations')
  }
  return {
    checkpointId: row.checkpointId,
    taskRefDigest: sha(row.taskRefDigest),
    ...(row.profileDigest === undefined ? {} : { profileDigest: sha(row.profileDigest) }),
    cost,
    executions: { required, completed, withinLimits, errorOrUnsupported },
    comparison: {
      planDigest: sha(comparison.planDigest),
      modelDigest: sha(comparison.modelDigest),
      nativeModelIdentity: normalizeCampaignModelIdentity(comparison.nativeModelIdentity),
      evaluatorDigest: sha(comparison.evaluatorDigest),
    },
    driverVersion: row.driverVersion,
    driverFingerprint: sha(row.driverFingerprint),
    outcomes,
    failureCode: row.failureCode as SealedCheckpointFailureReceipt['failureCode'],
    ...(interruptedAt === undefined ? {} : { interruptedAt }),
  }
}
