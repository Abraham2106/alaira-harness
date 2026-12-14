import { createHash } from 'node:crypto'
import { createReadStream, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DshSdkTaskEvaluator } from '../hosts/dsh-sdk/evaluator.ts'
import { collectProfilePersonaSuffix, profilePatchText } from '../hosts/dsh-sdk/profile-patch.ts'
import { LoopbackProductEvaluator } from '../hosts/loopback-eval/evaluator.ts'
import { withLlama, type LlamaTarget } from '../hosts/loopback-eval/managed.ts'
import { productReport, renderReportMarkdown } from '../evals/report.ts'
import { FileArtifactStore, SqliteEvalRunStore } from '../evals/run-store.ts'
import { runContextDigest, runProductEval } from '../evals/runner.ts'
import { resolveJudgements } from '../evals/judging.ts'
import { computeSubject } from '../evals/subject.ts'
import { loadProductSuite } from '../evals/suite-loader.ts'
import type { ProductEvaluator } from '../evals/ports.ts'
import type { EvalSplit, RunContext, Variant } from '../evals/types.ts'
import { SYSTEM_CLOCK } from '../stores/system-clock.ts'
import { hashValue } from '../tasks/canonical.ts'
import type { ModelDriverPort } from '../tasks/ports.ts'
import { acquireGpuLock } from './gpu-lock.ts'
import type { EvalConfig } from './eval-config.ts'
import { createJudge, loadCalibration, usingJudge } from './eval-calibration.ts'
import { atomicallyWrite } from './eval-evidence.ts'

const noDelegation = fileURLToPath(new URL('../../hosts-patches/evaluation-no-delegation.cordis.patch.yml', import.meta.url))

function within(path: string, parent: string): boolean {
  const fromParent = relative(parent, path)
  return !fromParent || (fromParent !== '..' && !fromParent.startsWith('..' + sep) && !isAbsolute(fromParent))
}

export function assertEvaluationRoots(config: EvalConfig): void {
  const root = resolve(config.roots.evaluator)
  const sources = [config.suiteDirectory, config.reservedCatalogDirectory, config.profileDirectory]
  for (const source of sources) {
    if (source && (within(root, resolve(source)) || within(resolve(source), root))) {
      throw new Error('Evaluation evidence root must be separate from task and profile directories')
    }
  }
  for (let path = root; ; path = dirname(path)) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Evaluation root traverses a symbolic link')
    if (dirname(path) === path) break
  }
}

function profileFiles(directory: string, projection: ReturnType<typeof collectProfilePersonaSuffix>, prefix = ''): { readonly path: string; readonly digest: string }[] {
  if (!lstatSync(directory).isDirectory()) throw new Error('Profile must be a regular directory')
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name)
    const name = prefix + entry.name
    if (entry.isSymbolicLink()) throw new Error('Profile contains a symbolic link: ' + name)
    if (entry.isDirectory()) return profileFiles(path, projection, name + '/')
    if (!entry.isFile()) throw new Error('Profile contains a nonregular file: ' + name)
    const bytes = readFileSync(path)
    projection.add(name, bytes)
    return [{ path: name, digest: createHash('sha256').update(bytes).digest('hex') }]
  }).sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0)
}

async function sha256File(path: string): Promise<string> {
  if (!lstatSync(path).isFile()) throw new Error('Evaluation input is not a regular file: ' + path)
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(path)) digest.update(chunk as Buffer)
  return digest.digest('hex')
}

function targetFor(config: EvalConfig, variant: Variant): LlamaTarget {
  const route = config.host.kind === 'llama.cpp' && config.host.routes.find(entry => entry.key === variant.key)
  if (!route) throw new Error('No managed server route for ' + variant.key)
  if (config.host.kind !== 'llama.cpp') throw new Error('Managed llama.cpp host required')
  return { model: variant.model, weights: route.weights, baseUrl: route.baseUrl, device: config.host.device }
}

function evaluatorFor(config: EvalConfig, root: string, profile: string, variant: Variant): ProductEvaluator {
  if (config.host.kind === 'llama.cpp') {
    return new LoopbackProductEvaluator(targetFor(config, variant).baseUrl, profile, config.turnTimeoutMs ?? 600_000)
  }
  return new DshSdkTaskEvaluator({
    launch: {
      nodePath: config.host.nodePath ?? process.execPath, dshBin: config.host.command,
      ...(config.host.nodeArgs ? { nodeArgs: config.host.nodeArgs } : {}),
      ...(config.host.patches ? { patches: config.host.patches } : {}),
    },
    workRoot: join(root, 'work'), noDelegationPatch: noDelegation,
    ...(config.turnTimeoutMs ? { turnTimeoutMs: config.turnTimeoutMs } : {}),
  })
}

export async function prepareEvaluation(config: EvalConfig) {
  assertEvaluationRoots(config)
  const suite = await loadProductSuite(config.suiteDirectory, config.reservedCatalogDirectory)
  const root = resolve(config.roots.evaluator)
  const directory = join(root, config.runId)
  const projection = collectProfilePersonaSuffix()
  const artifacts = config.profileDirectory === undefined ? [] : profileFiles(config.profileDirectory, projection)
  const profile = projection.finish()
  const first = config.variants[0]
  if (!first) throw new Error('At least one evaluation variant is required')
  const fingerprints = await Promise.all([
    sha256File(config.host.command),
    ...(config.host.kind === 'dsh-sdk'
      ? [...(config.host.patches ?? []), config.host.nodePath ?? process.execPath].map(sha256File)
      : config.host.routes.map(route => sha256File(route.weights))),
    ...(config.judge?.weights ? [sha256File(config.judge.weights)] : []),
  ])
  const verifierExtension = import.meta.url.endsWith('.ts') ? '.ts' : '.js'
  const dshEvidence = config.host.kind === 'dsh-sdk' ? {
    entrySha256: fingerprints[0]!,
    nodeSha256: fingerprints[(config.host.patches?.length ?? 0) + 1]!,
    basePatchSha256: fingerprints.slice(1, (config.host.patches?.length ?? 0) + 1),
    noDelegationPatchSha256: await sha256File(noDelegation),
    profilePatchSha256: profile ? createHash('sha256').update(profilePatchText(profile)).digest('hex') : null,
    verifierSha256: await Promise.all(
      ['verifier-child-runner', 'verifier-child', 'verifiers'].map(name =>
        sha256File(fileURLToPath(new URL('../tasks/' + name + verifierExtension, import.meta.url)))),
    ),
  } : null
  if (config.host.kind === 'llama.cpp' && config.judge?.weights && fingerprints.slice(1, -1).includes(fingerprints.at(-1)!)) {
    throw new Error('SELF_JUDGE: model and judge weights are identical')
  }
  const judge = createJudge(config, fingerprints)
  const calibration = loadCalibration(config, judge, suite)
  const subject = config.repository ? computeSubject(config.repository, config.profileDirectory) : undefined
  const context: RunContext = {
    runId: config.runId, suiteHash: suite.suiteHash, policyHash: suite.policyHash, subjectDigest: subject?.digest ?? '0'.repeat(64),
    profileDigest: hashValue({ artifacts, profile }),
    evaluatorFingerprint: evaluatorFor(config, directory, profile, first).fingerprint(),
    hostDigest: hashValue({ host: config.host, variants: config.variants, judge: config.judge ? {
      provider: config.judge.provider, model: config.judge.model, baseUrl: config.judge.baseUrl,
      gpuLayers: config.judge.gpuLayers ?? null,
    } : null, fingerprints, ...(dshEvidence === null ? {} : { dshEvidence }) }),
    ...(judge ? { judgeFingerprint: judge.fingerprint() } : {}),
    judgeCalibrated: calibration.calibrated,
  }
  return { root, directory, suite, context, profile, fingerprints, dshEvidence, judge, calibration, subject }
}

export type PreparedEvaluation = Awaited<ReturnType<typeof prepareEvaluation>>

const driver: ModelDriverPort = {
  metadata: { apiVersion: 1, id: 'product', kind: 'model', tools: 'declarative', implementation: { name: 'product-evaluation', version: '1' } },
}

export async function executeEvaluation(
  config: EvalConfig, prepared: PreparedEvaluation, split: EvalSplit, onlySmoke: boolean,
  phase: 'all' | 'execute' | 'judge', variantKey: string | undefined, signal: AbortSignal,
): Promise<number> {
  const variants = config.variants.filter(variant => variantKey === undefined || variant.key === variantKey)
  if (variants.length === 0) throw new Error('Unknown variant: ' + variantKey)
  mkdirSync(prepared.directory, { recursive: true, mode: 0o700 })
  const runLock = acquireGpuLock(join(prepared.directory, 'execution.lock'), 'Alaira eval run ' + config.runId)
  try {
    const gpuLock = config.gpu && acquireGpuLock(config.gpu.lockPath, 'Alaira product ' + config.runId)
    try {
      const store = new SqliteEvalRunStore(join(prepared.root, 'evals.sqlite'))
      try {
        const artifacts = new FileArtifactStore(join(prepared.root, 'artifacts'))
        const patches: string[] = []
        if (prepared.profile && config.host.kind === 'dsh-sdk') {
          const patchPath = join(prepared.directory, 'profile.cordis.patch.yml')
          atomicallyWrite(patchPath, profilePatchText(prepared.profile))
          patches.push(patchPath)
        }

        let total = 0
        for (const variant of phase === 'judge' ? [] : variants) {
          signal.throwIfAborted()
          const evaluator = evaluatorFor(config, prepared.directory, prepared.profile, variant)
          const operation = () => runProductEval({
            evaluator, clock: SYSTEM_CLOCK, store, artifacts, driver, authority: { signal, alive: () => !signal.aborted },
          }, { context: prepared.context, suite: prepared.suite, split, onlySmoke, phase, variant, patches })
          const rows = config.host.kind === 'llama.cpp'
            ? await withLlama(config.host.command, targetFor(config, variant), config.host.gpuLayers ?? 99,
              join(prepared.directory, 'runtime-' + variant.key + '.log'), signal, operation)
            : await operation()
          total += rows.length
        }
        const judge = prepared.judge
        if (phase === 'judge' && !judge) throw new Error('A separate judge must be configured')
        if (phase !== 'execute' && judge) {
          store.assertRun(prepared.context.runId, runContextDigest(prepared.context))
          const keys = new Set(variants.map(variant => variant.key))
          const cases = prepared.suite.cases.filter(entry => entry.meta.split === split && (!onlySmoke || entry.meta.smoke))
          const caseKeys = new Set(cases.map(entry => entry.meta.taskId + '@' + entry.meta.taskVersion))
          const pending = store.list(prepared.context.runId).filter(row =>
            keys.has(row.key.variantKey) && caseKeys.has(row.key.taskId + '@' + row.key.taskVersion) &&
            (!onlySmoke || row.key.repetition === 1) && (row.reason === 'judge-pending' || row.reason === 'judge-failed'))
          if (pending.length > 0) {
            const judged = await usingJudge(config, prepared, signal, () =>
              resolveJudgements({ judge, artifacts, store, signal }, prepared.suite, cases, pending))
            if (phase === 'judge') total = judged
          }
        }
        return total
      } finally { store.close() }
    } finally { gpuLock?.release() }
  } finally { runLock.release() }
}

export function writeEvaluationReport(config: EvalConfig, prepared: PreparedEvaluation, split: EvalSplit) {
  const store = new SqliteEvalRunStore(join(prepared.root, 'evals.sqlite'))
  try {
    store.assertRun(prepared.context.runId, runContextDigest(prepared.context))
    const rows = store.list(prepared.context.runId)
    const report = productReport(prepared.suite, split, config.variants, rows, prepared.context,
      store.testQueryCount(prepared.suite.suiteHash))
    const path = join(prepared.root, 'reports', config.runId + '-' + split)
    atomicallyWrite(path + '.json', JSON.stringify({
      ...report,
      runtime: { kind: config.host.kind, inputDigests: prepared.fingerprints },
      calibration: prepared.calibration.evidence,
      ownerReview: prepared.suite.policy.approvedBy?.startsWith('agent:') ||
        prepared.suite.cases.some(entry => entry.meta.reviewedBy?.startsWith('agent:')) ? 'pending' : 'recorded',
    }, null, 2) + '\n')
    atomicallyWrite(path + '.md', renderReportMarkdown(report))
    return { report, json: path + '.json', markdown: path + '.md' }
  } finally { store.close() }
}
