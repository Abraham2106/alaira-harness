/** Evaluate explicit artifacts against one task definition; candidate content is never executed. */
import { deepFreeze } from '@deepseek-ai/dsh-util-values'
import { normalizeArtifact } from './artifact.ts'
import { TaskSuiteError } from './error.ts'
import { verify } from './verifiers.ts'
import type { TaskCheck, TaskDefinition, TaskResult, TaskStatus } from './types.ts'

/**
 * Evaluate one artifact against a task's deterministic verifier.
 * Unsupported declarations and malformed artifacts produce `unsupported` and `error` respectively;
 * a verifier observation error is reported as `error`, never as a synthetic baseline.
 * @param definition Parsed task definition.
 * @param artifact Caller-supplied candidate output, treated as data only.
 * @returns Immutable synthetic result with no baseline claim.
 */
export function evaluateTask(definition: TaskDefinition, artifact: unknown): Promise<TaskResult> {
  return Promise.resolve().then(() => evaluateArtifact(definition, artifact))
}

function evaluateArtifact(definition: TaskDefinition, artifact: unknown): TaskResult {
  const { manifest } = definition
  if (definition.unsupportedReason !== null) {
    return result(definition, 'unsupported', definition.unsupportedReason, [], null)
  }

  let normalized: ReturnType<typeof normalizeArtifact>
  try {
    normalized = normalizeArtifact(artifact, manifest.limits)
  } catch (error) {
    return result(definition, 'error', describe(error), [], null)
  }

  let checks: readonly TaskCheck[]
  try {
    checks = verify(definition, normalized.artifact)
  } catch (error) {
    return result(definition, 'error', describe(error), [], normalized.hash)
  }
  const status = overallStatus(checks)
  const detail = status === 'error'
    ? checks.find(entry => entry.status === 'error')?.detail ?? 'Verifier reported an error'
    : null
  return result(definition, status, detail, checks, normalized.hash)
}

function overallStatus(checks: readonly TaskCheck[]): TaskStatus {
  if (checks.some(entry => entry.status === 'error')) return 'error'
  if (checks.some(entry => entry.status === 'fail')) return 'fail'
  return 'pass'
}

function result(
  definition: TaskDefinition,
  status: TaskStatus,
  detail: string | null,
  checks: readonly TaskCheck[],
  artifactHash: string | null,
): TaskResult {
  return deepFreeze({
    taskId: definition.manifest.id,
    taskVersion: definition.manifest.version,
    manifestHash: definition.manifestHash,
    inputHash: definition.inputHash,
    artifactHash,
    evidenceKind: 'synthetic' as const,
    baseline: false as const,
    status,
    detail,
    checks: Object.freeze([...checks]),
    metric: structuredClone(definition.manifest.metric),
    metricValue: status === 'pass' ? 1 : status === 'fail' ? 0 : null,
  })
}

function describe(error: unknown): string {
  if (error instanceof TaskSuiteError) return `${error.code}: ${error.message}`
  return 'Unexpected verifier failure'
}
