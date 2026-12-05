import type { Clock } from '../stores/clock.ts'
import { hashValue } from '../tasks/canonical.ts'
import { isCostBearingError, type EvaluationRequestPort, type ModelDriverPort } from '../tasks/ports.ts'
import type { CandidateArtifact } from '../tasks/types.ts'
import { classifyError, classifyResult } from './classify.ts'
import type { ArtifactStore, EvalRunStore, ProductAuthority, ProductEvaluator } from './ports.ts'
import type { EvalSplit, ExecutionKey, ExecutionRecord, ProductCase, ProductSuite, RunContext, Variant } from './types.ts'

export interface RunnerDeps {
  readonly evaluator: ProductEvaluator
  readonly store: EvalRunStore
  readonly artifacts: ArtifactStore
  readonly clock: Clock
  readonly driver: ModelDriverPort
  readonly authority: ProductAuthority
}

export interface RunPlan {
  readonly context: RunContext
  readonly suite: ProductSuite
  readonly split: EvalSplit
  readonly onlySmoke: boolean
  readonly variant: Variant
  readonly patches: readonly string[]
  readonly phase: 'execute' | 'judge' | 'all'
}

function checkAuthority(authority: ProductAuthority): void {
  authority.signal.throwIfAborted()
  if (!authority.alive()) throw new Error('Evaluation authority is unavailable')
}

function wallTime(clock: Clock): number {
  const time = Date.parse(clock.now())
  if (!Number.isFinite(time)) throw new Error('Evaluation clock returned an invalid timestamp')
  return time
}

function requestFor(variant: Variant): EvaluationRequestPort {
  return {
    provider: variant.provider,
    model: variant.model,
    ...(variant.maxTokens === undefined ? {} : { maxTokens: variant.maxTokens }),
  }
}

async function execute(
  deps: RunnerDeps, plan: RunPlan, entry: ProductCase, key: ExecutionKey,
): Promise<ExecutionRecord> {
  const { authority, store, clock } = deps
  const { abandonedAttempts } = store.reserve(key)
  const start = wallTime(clock)
  let artifact: CandidateArtifact | undefined
  let result: Awaited<ReturnType<ProductEvaluator['evaluate']>>
  try {
    result = await deps.evaluator.evaluate(entry.task, deps.driver, requestFor(plan.variant), authority, {
      patches: plan.patches,
      onArtifact: captured => {
        if (artifact !== undefined) throw new Error('Evaluator captured more than one artifact')
        artifact = captured
      },
    })
  } catch (error) {
    checkAuthority(authority)
    const wallMs = Math.max(0, wallTime(clock) - start)
    const billedUsd = error instanceof Error && 'billedUsd' in error ? error.billedUsd : undefined
    const costError = isCostBearingError(error) ? error : undefined
    return {
      key, ...classifyError(error), wallMs, abandonedAttempts, failedChecks: [],
      cost: costError?.cost ?? { unit: 'tokens', total: 0, modelCalls: 0, complete: false },
      ...(costError?.metering === undefined ? {} : { metering: costError.metering }),
      ...(typeof billedUsd === 'number' && Number.isFinite(billedUsd) && billedUsd >= 0 ? { billedUsd } : {}),
    }
  }
  checkAuthority(authority)
  const wallMs = Math.max(0, wallTime(clock) - start)
  const artifactHash = artifact === undefined ? undefined : hashValue(artifact)
  if (artifactHash !== undefined && artifact !== undefined) deps.artifacts.put(artifactHash, artifact)
  const classified = classifyResult(result.verification)
  const outcome = classified.outcome === 'pass' && entry.meta.judge
    ? { outcome: 'unknown' as const, reason: 'judge-pending' } : classified
  return {
    key, ...outcome, wallMs, abandonedAttempts,
    failedChecks: result.verification.checks.filter(check => check.status !== 'pass').map(check => check.id),
    cost: result.cost,
    ...(result.metering === undefined ? {} : { metering: result.metering }),
    ...(result.usage === undefined ? {} : { usage: result.usage }),
    ...(result.billedUsd === undefined ? {} : { billedUsd: result.billedUsd }),
    ...(artifactHash === undefined ? {} : { artifactHash }),
  }
}

/** Calibration can be recorded after execution and binds to the already-declared judge. */
export function runContextDigest(context: RunContext): string {
  return hashValue({ ...context, judgeCalibrated: false })
}

/** Execute serially. A cancellation leaves the in-flight key reserved for the next invocation. */
export async function runProductEval(deps: RunnerDeps, plan: RunPlan): Promise<readonly ExecutionRecord[]> {
  const { context, suite, split, variant, onlySmoke } = plan
  if (onlySmoke && split !== 'dev') throw new Error('Smoke runs require dev')
  if (plan.phase === 'judge') throw new Error('JUDGE_NOT_CONFIGURED')
  if (suite.suiteHash !== context.suiteHash || suite.policyHash !== context.policyHash) {
    throw new Error('Run context does not match its suite or floor policy')
  }
  const cases = suite.cases.filter(entry => entry.meta.split === split && (!onlySmoke || entry.meta.smoke))
  if (cases.length === 0) throw new Error('No product cases match this run plan')
  checkAuthority(deps.authority)
  deps.store.openRun(context.runId, runContextDigest(context))
  if (split === 'test') deps.store.countTestQuery(suite.suiteHash, context.runId)
  const repetitions = onlySmoke ? 1 : suite.policy.repetitions
  const records: ExecutionRecord[] = []
  for (const { meta, task } of cases) {
    for (let repetition = 1; repetition <= repetitions; repetition++) {
      checkAuthority(deps.authority)
      const key: ExecutionKey = {
        runId: context.runId, variantKey: variant.key,
        taskId: meta.taskId, taskVersion: meta.taskVersion, repetition,
      }
      const existing = deps.store.get(key)
      if (existing !== null && (existing.outcome !== 'infra_error' || existing.reason === 'judge-failed')) {
        records.push(existing)
        continue
      }
      if (existing !== null) deps.store.reopen(key)
      checkAuthority(deps.authority)
      const execution = await execute(deps, plan, { meta, task }, key)
      checkAuthority(deps.authority)
      deps.store.settle(execution)
      records.push(execution)
    }
  }
  return Object.freeze(records)
}
