import { readFileSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { calibrateJudge, isCalibrationValid, type JudgeCalibrationObservation } from '../evals/calibration.ts'
import { judgeWithRetry } from '../evals/judging.ts'
import { LoopbackJudge } from '../hosts/judge-loopback/judge.ts'
import { withLlama } from '../hosts/loopback-eval/managed.ts'
import { s } from '../schema.ts'
import { SYSTEM_CLOCK } from '../stores/system-clock.ts'
import { hashValue, isRecord } from '../tasks/canonical.ts'
import { acquireGpuLock } from './gpu-lock.ts'
import type { PreparedEvaluation } from './eval-compose.ts'
import { atomicallyWrite } from './eval-evidence.ts'
import type { EvalConfig } from './eval-config.ts'
import type { ProductSuite } from '../evals/types.ts'

const input = s.strictObject({
  format: s.literal('alaira-inline-judge-labels'), formatVersion: s.literal(1),
  labeler: s.string().refine(value => Boolean(value.trim()), { message: 'expected labeler identity' }),
  labels: s.array(s.strictObject({
    id: s.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    rubricId: s.string(),
    input: s.string(), answer: s.string(),
    field: s.string().regex(/^\/(?:[^~]|~[01])*$/).optional(),
    label: s.enum(['correct', 'incorrect']),
  })),
})

export function createJudge(config: EvalConfig, fingerprints: readonly string[]): LoopbackJudge | undefined {
  const judge = config.judge
  if (!judge) return undefined
  return new LoopbackJudge(judge.baseUrl, judge.provider, judge.model, judge.weights ? fingerprints.at(-1) : undefined)
}

function calibrationPath(config: EvalConfig): string {
  const path = config.judge?.calibrationPath ?? join(config.roots.evaluator, 'judge-calibration.json')
  const fromRoot = relative(config.roots.evaluator, path)
  if (!fromRoot || isAbsolute(fromRoot) || fromRoot === '..' || fromRoot.startsWith('..' + sep)) {
    throw new Error('Calibration evidence must stay within its evaluator root')
  }
  return path
}

function rubricHashes(suite: ProductSuite): readonly string[] {
  return suite.rubrics.map(hashValue).sort()
}

function calibrationCoverage(evidence: Record<string, unknown>, suite: ProductSuite): boolean {
  if (!Array.isArray(evidence.coverage)) return false
  const available = new Set<string>()
  for (const item of evidence.coverage) {
    if (!isRecord(item) || typeof item.rubricId !== 'string' ||
        (item.field !== undefined && typeof item.field !== 'string')) return false
    available.add(JSON.stringify([item.rubricId, item.field ?? null]))
  }
  return suite.cases.every(entry => !entry.meta.judge || available.has(JSON.stringify([
    entry.meta.judge.rubricId, entry.meta.judge.pointer ?? null,
  ])))
}

export function loadCalibration(config: EvalConfig, judge: LoopbackJudge | undefined, suite: ProductSuite) {
  if (!judge) return { calibrated: false, evidence: null }
  let evidence: unknown
  try { evidence = JSON.parse(readFileSync(calibrationPath(config), 'utf8')) as unknown }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return { calibrated: false, evidence: null }
    throw error
  }
  if (!isRecord(evidence)) throw new Error('Malformed calibration evidence')
  return { calibrated: isCalibrationValid(evidence.record, judge.fingerprint(), rubricHashes(suite)) &&
    calibrationCoverage(evidence, suite), evidence }
}

export async function usingJudge<T>(
  config: EvalConfig, prepared: PreparedEvaluation, signal: AbortSignal, operation: () => Promise<T>,
): Promise<T> {
  const configured = config.judge
  if (!configured) throw new Error('A separate judge must be configured')
  if (config.host.kind === 'llama.cpp') {
    if (!configured.weights) throw new Error('Managed judge requires its own weights')
    return withLlama(config.host.command, { baseUrl: configured.baseUrl, model: configured.model, weights: configured.weights, device: config.host.device, reasoningBudget: 0 },
      configured.gpuLayers ?? config.host.gpuLayers ?? 99, join(prepared.directory, 'runtime-judge.log'), signal, operation)
  }
  return operation()
}

export async function runCalibration(
  config: EvalConfig, prepared: PreparedEvaluation, labelsPath: string, signal: AbortSignal,
) {
  const judge = prepared.judge
  if (!judge || !config.gpu) throw new Error('A separate judge and shared GPU lock are required')
  const labelsFile = input.parse(JSON.parse(readFileSync(labelsPath, 'utf8')) as unknown)
  const rubrics = new Map(prepared.suite.rubrics.map(rubric => [rubric.id, rubric.text]))
  const checked = labelsFile.labels.map(entry => {
    const rubric = rubrics.get(entry.rubricId)
    if (!rubric || !entry.input.trim() || !entry.answer.trim()) throw new Error('Invalid calibration example: ' + entry.id)
    return { ...entry, rubric, artifactHash: hashValue({ input: entry.input, answer: entry.answer, rubric,
      ...(entry.field === undefined ? {} : { field: entry.field }) }) }
  })
  if (checked.length < 40 || checked.filter(entry => entry.label === 'incorrect').length < 15 ||
      new Set(checked.map(entry => entry.id)).size !== checked.length ||
      new Set(checked.map(entry => entry.artifactHash)).size !== checked.length) {
    throw new Error('Calibration needs at least 40 independent examples and 15 incorrect labels')
  }

  const gpuLock = acquireGpuLock(config.gpu.lockPath, 'Alaira judge calibration')
  try {
    const observed = await usingJudge(config, prepared, signal, async () => {
      const observations: JudgeCalibrationObservation[] = []
      let failed = 0
      let modelCalls = 0
      let tokens = 0
      for (const entry of checked) {
        signal.throwIfAborted()
        const reply = await judgeWithRetry(judge, { answer: entry.answer, input: entry.input, rubric: entry.rubric,
          ...(entry.field === undefined ? {} : { field: entry.field }) }, signal)
        if (reply.status === 'failed') failed++
        modelCalls += reply.cost.modelCalls
        tokens += reply.cost.total
        observations.push({
          artifactHash: entry.artifactHash, taskId: entry.id,
          verdict: reply.status === 'ok' ? reply.verdict.verdict : 'unknown',
        })
      }
      return { observations, failed, modelCalls, tokens }
    })
    const record = calibrateJudge({
      format: 'alaira-judge-labels', formatVersion: 1, labeler: labelsFile.labeler,
      labels: checked.map(entry => ({ artifactHash: entry.artifactHash, taskId: entry.id, label: entry.label })),
    }, observed.observations, {
      judgeFingerprint: judge.fingerprint(), judgeIdentity: judge.identity,
      rubricHashes: rubricHashes(prepared.suite), date: SYSTEM_CLOCK.now().slice(0, 10),
    })
    const path = calibrationPath(config)
    const coverage = new Map<string, { readonly rubricId: string, readonly field?: string }>()
    checked.forEach((entry, index) => {
      if (observed.observations[index]?.verdict === 'unknown') return
      const key = JSON.stringify([entry.rubricId, entry.field ?? null])
      coverage.set(key, { rubricId: entry.rubricId, ...(entry.field === undefined ? {} : { field: entry.field }) })
    })
    atomicallyWrite(path, JSON.stringify({
      record, labelDigest: hashValue(labelsFile), observations: observed.observations,
      coverage: [...coverage.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, value]) => value),
      failed: observed.failed, modelCalls: observed.modelCalls, tokens: observed.tokens,
      ownerReview: labelsFile.labeler.startsWith('agent:') ? 'pending' : 'recorded',
    }, null, 2) + '\n')
    return { record, path }
  } finally { gpuLock.release() }
}
