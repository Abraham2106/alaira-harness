/** Build {@link SelfImprovingCampaignDeps} from Cordis host context (Algorithm 1 integration layer). */
import { createHash, randomUUID } from 'node:crypto'
import { access, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AuditActorId } from '@deepseek-ai/dsh-alaira-audit'
import type { DriverId, ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { createMessage, type GenerateOptions } from '@deepseek-ai/dsh-llm'
import { ExperimentLedger, createHostMarkCredential, type ExperimentAuditRecord } from '@deepseek-ai/dsh-alaira-experiment-ledger'
import type { GateAblationConfig } from '@deepseek-ai/dsh-alaira-gate'
import { admitCandidateDiff, buildSurfaceManifest } from '@deepseek-ai/dsh-alaira-harness-profile'
import type { SurfaceManifest } from '@deepseek-ai/dsh-alaira-harness-profile'
import { createDefaultModelProposerHook, ProposerAdapter, writeUserlandFile } from '@deepseek-ai/dsh-alaira-proposer'
import { assertProposerSampling, mineFailures } from '@deepseek-ai/dsh-alaira-proposer'
import {
  CampaignEvaluator,
  CampaignEvaluationError,
  CampaignEvidenceStore,
  EvaluationRuns,
  GitSnapshotter,
  ModelTaskEvaluator,
  SealedCheckpointRunner,
  SealedSuiteError,
  createDockerUserlandExecutor,
  driverFingerprint,
  driverVersionLabel,
  loadTaskCatalog,
  splitTaskCatalog,
  type CampaignKernelResult,
  type SealedCheckpointRegistration,
  type SealedCheckpointResult,
} from '@deepseek-ai/dsh-alaira-task-suite'
import { DockerEvaluationRunner } from '@deepseek-ai/dsh-alaira-task-suite'
import {
  ActiveHarnessPointer,
  ModelHarnessProfileStore,
  assertUserlandToolsPreflight,
  computeProfileDigest,
  identityKey,
  openIsolatedEvaluationOverlays,
  pointerPath,
  sha256File,
  type IsolatedCallableUserlandTool,
  type ModelHarnessProfile,
  type UserlandIsolatedExecutor,
} from '@deepseek-ai/dsh-alaira-userland'
import { SelfImprovingJournal } from './journal.ts'
import { applySealedRegression, sealedRegressionPolicyDigest, type SealedRegressionCheck, type SealedRegressionDecision } from './sealed-regression.ts'
import type { MergePatch } from './merge.ts'
import { runSelfImprovingCampaign, type SelfImprovingCampaignDeps, type SelfImprovingConfig } from './loop.ts'

export interface SelfImprovingHarnessHostConfig {
  readonly enabled: boolean
  readonly evaluationSessionId?: string
  /** One operation per configured host: ordinary optimization or independent sealed evaluation. */
  readonly executionMode?: 'campaign' | 'sealed' | 'baseline'
  /** Separate durable per-execution evidence for baseline-only evaluation. */
  readonly baselineEvidencePath?: string
  readonly baselineTemperature?: number
  readonly baselineMaxTokens?: number
  readonly baselineSeed?: number
  readonly maxRounds: number
  readonly tauPar: number
  readonly candidateCount: number
  readonly rho: number
  readonly costBudget?: number
  readonly proposerSeed?: string
  readonly proposerTemperature?: number
  readonly journalPath: string
  readonly ledgerPath: string
  readonly ledgerMaxRecords: number
  readonly gitRoot?: string
  readonly profilesDirectory?: string
  readonly driverId?: string
  readonly campaignId?: string
  readonly catalogDirectory?: string
  readonly partitionSeed: string
  readonly repetitions: number
  readonly markActor: string
  readonly identityDriverId: string
  readonly identityModelId: string
  /** When set, {@link CampaignEvaluator} uses this runner instead of the missing-docker placeholder. */
  readonly evaluationDocker?: {
    readonly executable: string
    readonly image: string
  }
  /** Opt in to explicit, complete pre-step decisions on Linux. Requires evaluationDocker. */
  readonly strictLinuxGuards?: boolean
  /** Absolute git executable for git-snapshot catalog tasks during live evaluation. */
  readonly evaluationGitExecutable?: string
  /** Protocol condition ablation (e.g. C1); fixed before the campaign starts. */
  readonly gateAblation?: GateAblationConfig
  /** Independent host operation; ordinary start never executes or receives these results. */
  readonly sealedEvaluation?: {
    readonly statePath: string
    readonly nSl: number
    readonly checkpoints: readonly (SealedCheckpointRegistration & { readonly profileDigest: string })[]
    readonly regressionChecks?: readonly SealedRegressionCheck[]
  }
}

export interface SelfImprovingHostSeam {
  readonly evaluateBaseline?: () => Promise<CampaignKernelResult>
  readonly evaluatePatches?: (patches: readonly MergePatch[]) => Promise<CampaignKernelResult>
}

export interface BuiltSelfImprovingHost {
  readonly deps: SelfImprovingCampaignDeps
  /** Independent checkpoint operation; caller must use a separate evaluation process from the ordinary cycle. */
  readonly runSealedCheckpoint: (checkpointId: string) => Promise<SealedCheckpointResult & { readonly profileDigest: string }>
  readonly applySealedRegression: (checkId: string) => Promise<SealedRegressionDecision>
  readonly runBaseline: (sessionId?: string) => Promise<BaselineReceipt>
  readonly dispose: () => Promise<void>
}

export interface BaselineReceipt {
  readonly evaluationId: string
  readonly profileDigest: string
  readonly comparison: CampaignKernelResult['comparison']
  readonly cost: CampaignKernelResult['cost']
  readonly executions: CampaignKernelResult['executions']
  readonly evidenceRecords: number
}

function resolveGitRoot(config: SelfImprovingHarnessHostConfig): string {
  return config.gitRoot ?? process.env.DSH_WORKSPACE_ROOT ?? process.cwd()
}

function resolveProfilesDirectory(config: SelfImprovingHarnessHostConfig, gitRoot: string): string {
  return config.profilesDirectory ?? join(gitRoot, 'alaira', 'profiles')
}

export function llmProviderForDriver(identityDriverId: string): string {
  if (identityDriverId.startsWith('api:')) return identityDriverId.slice('api:'.length)
  // Local ModelDriver IDs are also their route-bound LLM provider IDs.
  if (identityDriverId.startsWith('alaira-')) return identityDriverId
  return 'self-improving'
}

async function ensureBootstrapProfile(
  gitRoot: string,
  profilesDirectory: string,
  identity: { readonly driverId: string; readonly modelId: string },
  manifest: SurfaceManifest,
): Promise<{
  readonly store: ModelHarnessProfileStore
  readonly pointer: ActiveHarnessPointer
  readonly profileDigest: string
  readonly nextRevision: (patches: readonly MergePatch[]) => Promise<string>
  readonly withCandidate: <T>(
    baseDigest: string, patches: readonly MergePatch[], body: (root: string, profile: ModelHarnessProfile) => Promise<T>,
  ) => Promise<T>
}> {
  const promptRel = 'userland/prompts/base.txt'
  const store = await ModelHarnessProfileStore.open(profilesDirectory, gitRoot)
  const pointer = await ActiveHarnessPointer.open(
    pointerPath(profilesDirectory, identityKey(identity)),
    store,
  )
  let profile = await pointer.activeProfile()
  if (!profile) {
    await mkdir(join(gitRoot, 'userland', 'prompts'), { recursive: true })
    try {
      await writeFile(join(gitRoot, promptRel), 'Follow the task instructions using only the available tools.\n', { flag: 'wx' })
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error
    }
    profile = await store.register({
      version: 1, identity, revision: 1,
      artifacts: [{ path: promptRel, digest: await sha256File(join(gitRoot, promptRel)) }], context: {},
    })
    await pointer.activate(profile.digest)
  }
  const snapshotParent = join(profilesDirectory, 'snapshots')
  const withCandidate = <T>(
    baseDigest: string, patches: readonly MergePatch[], body: (root: string, profile: ModelHarnessProfile) => Promise<T>,
  ): Promise<T> => store.withSnapshot(baseDigest, snapshotParent, async (root, base) => {
    for (const patch of patches) await writeUserlandFile(root, patch.relativePath, patch.content, manifest)
    const admission = await admitCandidateDiff(manifest, root, patches.map(patch => ({
      relativePath: patch.relativePath, diffBytes: Buffer.byteLength(patch.content),
    })))
    if (admission.decision === 'deny') throw new Error(`candidate-profile: ${admission.reason}`)
    const artifactMap = new Map(base.artifacts.map(artifact => [artifact.path, artifact.digest]))
    for (const patch of patches) {
      artifactMap.set(patch.relativePath, await sha256File(join(root, patch.relativePath)))
    }
    const nextBody = {
      version: 1 as const, identity: base.identity, revision: base.revision + 1,
      artifacts: [...artifactMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([path, digest]) => ({ path, digest })),
      context: base.context,
    }
    const candidate = { ...nextBody, digest: computeProfileDigest(nextBody) }
    await store.archive(candidate, root)
    return body(root, candidate)
  })
  const nextRevision = async (patches: readonly MergePatch[]): Promise<string> => {
    const active = pointer.active
    if (!active) throw new Error('candidate-profile: no active base revision')
    return withCandidate(active.profileDigest, patches, async (root, candidate) => {
      const registered = await store.register(candidate, root)
      return registered.digest
    })
  }
  return { store, pointer, profileDigest: profile.digest, nextRevision, withCandidate }
}

function auditRecordFor(driver: ModelDriver, runId: string): ExperimentAuditRecord {
  return {
    runId,
    driverId: driver.metadata.id,
    origin: 'evaluation',
    phase: 'started',
    at: new Date().toISOString(),
    native: {
      engine: driver.metadata.implementation.name,
      version: driverVersionLabel(driver),
    },
  }
}

/** Construct host deps; uses {@link CampaignEvaluator} when `driverId` + `catalogDirectory` are set. */
export async function buildSelfImprovingCampaignDeps(
  ctx: Context,
  config: SelfImprovingHarnessHostConfig,
  seam: SelfImprovingHostSeam = {},
): Promise<BuiltSelfImprovingHost> {
  if (config.strictLinuxGuards && (process.platform !== 'linux' || !config.evaluationDocker)) {
    throw new Error('self-improving-config: strictLinuxGuards requires Linux and evaluationDocker')
  }
  const admission = ctx.get('alairaHarnessProfile')
  if (config.evaluationSessionId !== undefined && !/^[A-Za-z0-9_-]{1,200}$/.test(config.evaluationSessionId)) throw new Error('Invalid evaluation session identity')
  if (!admission) {
    throw new Error('self-improving-start: alaira-harness-profile row is required')
  }
  const hasBaselineHook = seam.evaluateBaseline !== undefined
  const hasPatchHook = seam.evaluatePatches !== undefined
  if (hasBaselineHook !== hasPatchHook) {
    throw new Error('self-improving-config: evaluateBaseline and evaluatePatches hooks must be provided together')
  }
  const directEvaluator = config.driverId !== undefined && config.catalogDirectory !== undefined
    ? { driverId: config.driverId, catalogDirectory: config.catalogDirectory }
    : undefined
  const hasDriverId = config.driverId !== undefined
  const hasCatalogDirectory = config.catalogDirectory !== undefined
  if (config.enabled && hasDriverId !== hasCatalogDirectory) {
    throw new Error('self-improving-config: driverId and catalogDirectory must be provided together')
  }
  if (config.enabled && !hasBaselineHook && (!hasDriverId || !hasCatalogDirectory)) {
    throw new Error(
      'self-improving-config: enabled host requires driverId and catalogDirectory, or both evaluation hooks',
    )
  }
  if (config.enabled && directEvaluator) {
    if (!isAbsolute(directEvaluator.catalogDirectory)) {
      throw new Error('self-improving-config: catalogDirectory must be an absolute path')
    }
    if (config.identityDriverId !== directEvaluator.driverId) {
      throw new Error('self-improving-config: identityDriverId must match driverId')
    }
    if (!config.identityModelId.trim() || config.identityModelId === 'self-improving-model') {
      throw new Error('self-improving-config: direct evaluation requires an exact identityModelId')
    }
  }
  if (config.enabled && config.executionMode === 'baseline'
    && (!config.campaignId || !config.baselineEvidencePath || !isAbsolute(config.baselineEvidencePath)
      || config.baselineTemperature === undefined || !Number.isFinite(config.baselineTemperature)
      || config.baselineTemperature < 0 || config.baselineTemperature > 2
      || config.baselineMaxTokens === undefined || !Number.isSafeInteger(config.baselineMaxTokens) || config.baselineMaxTokens < 1
      || config.baselineSeed !== undefined
        && (!Number.isSafeInteger(config.baselineSeed) || config.baselineSeed < 0 || config.baselineSeed > 0xffffffff))) {
    throw new Error('baseline-config: campaignId, absolute evidence path, temperature and maxTokens are required')
  }
  const audit = ctx.get('alairaAudit')
  const drivers = ctx.get('alairaDrivers')
  if (config.enabled && directEvaluator && (!audit || !drivers)) {
    throw new Error('self-improving-config: direct evaluation requires alairaAudit and alairaDrivers services')
  }
  const catalog = config.enabled && directEvaluator
    ? loadTaskCatalog(directEvaluator.catalogDirectory)
    : undefined
  const registeredDriver = config.enabled && directEvaluator && drivers
    ? drivers.model(brandString<DriverId>(directEvaluator.driverId))
    : undefined
  if (config.enabled && config.executionMode === 'baseline' && config.baselineSeed !== undefined
    && registeredDriver?.metadata.samplingSeed !== 'uint32') {
    throw new Error('baseline-config: driver lacks native sampler seed support')
  }
  const gitRoot = resolveGitRoot(config)
  assertProposerSampling(config.proposerSeed, config.proposerTemperature)
  if (config.enabled && config.proposerSeed !== undefined && registeredDriver?.metadata.samplingSeed !== 'uint32') {
    throw new Error('self-improving-config: configured proposer driver lacks native sampler seed support')
  }
  const manifest: SurfaceManifest = buildSurfaceManifest(admission.loaded)
  const ledger = await ExperimentLedger.open(config.ledgerPath, config.ledgerMaxRecords)
  let journal: SelfImprovingJournal
  try { journal = await SelfImprovingJournal.open(config.journalPath) }
  catch (error) { ledger.close(); throw error }
  let evaluationRuns: EvaluationRuns | undefined
  let userlandExecutor: UserlandIsolatedExecutor | undefined
  let baselineDigest: string | undefined
  let proposerFiles: readonly { relativePath: string; digest: string; content: string }[] = []
  let evaluationAuthorityAbort: AbortController | undefined
  let sealedRunner: SealedCheckpointRunner | undefined
  let baselineEvidence: CampaignEvidenceStore | undefined
  const dispose = (): Promise<void> => {
    evaluationAuthorityAbort?.abort()
    const errors: unknown[] = []
    for (const close of [
      () => { sealedRunner?.close() },
      () => { baselineEvidence?.close() },
      () => { evaluationRuns?.close() },
      () => { journal.close() },
      () => { ledger.close() },
    ]) {
      try { close() }
      catch (error) { errors.push(error) }
    }
    if (errors.length > 0) throw new AggregateError(errors, 'Self-improving host cleanup failed')
    return Promise.resolve()
  }
  try {
    const identity = { driverId: config.identityDriverId, modelId: config.identityModelId } as const
    const { store: profileStore, pointer, profileDigest, nextRevision, withCandidate } = await ensureBootstrapProfile(
      gitRoot,
      resolveProfilesDirectory(config, gitRoot),
      identity,
      manifest,
    )

    const campaignId = config.campaignId ?? `campaign-${randomUUID()}`
    const loopConfig: SelfImprovingConfig = {
      enabled: config.enabled && (config.executionMode ?? 'campaign') === 'campaign',
      maxRounds: config.maxRounds,
      tauPar: config.tauPar,
      candidateCount: config.candidateCount,
      ...(config.proposerSeed === undefined ? {} : { proposerSeed: config.proposerSeed }),
      ...(config.proposerTemperature === undefined ? {} : { proposerTemperature: config.proposerTemperature }),
      rho: config.rho,
      ...(config.costBudget !== undefined ? { costBudget: config.costBudget } : {}),
    }

    let evaluateBaseline = seam.evaluateBaseline
    let evaluatePatches = seam.evaluatePatches
    let driver: ModelDriver | undefined
    let suiteDigest = '0'.repeat(64)
    let evaluator: CampaignEvaluator | undefined
    let baselineSessionId: string | undefined
    let runBaseline: BuiltSelfImprovingHost['runBaseline'] = () => {
      throw new Error('baseline: direct configured evaluator required')
    }
    let runSealedCheckpoint: BuiltSelfImprovingHost['runSealedCheckpoint'] = () => {
      throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-checkpoint: configure sealedEvaluation and a real host evaluator')
    }
    let applySealedCheck: BuiltSelfImprovingHost['applySealedRegression'] = () => {
      throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-regression: configure independent registered checks')
    }

    if (config.driverId && config.catalogDirectory && audit && drivers) {
      const activeCatalog = catalog ?? loadTaskCatalog(config.catalogDirectory)
      suiteDigest = activeCatalog.hash
      const split = splitTaskCatalog(activeCatalog, { seed: config.partitionSeed })
      evaluationRuns = new EvaluationRuns(join(gitRoot, '.runtime', 'self-improving-runs.sqlite'))
      const runner = new DockerEvaluationRunner(
        config.evaluationDocker ?? {
          executable: join(gitRoot, '.runtime', 'missing-docker'),
          image: `sha256:${'0'.repeat(64)}`,
        },
      )
      const git = config.evaluationGitExecutable
        ? new GitSnapshotter(config.evaluationGitExecutable)
        : undefined
      const taskEvaluator = new ModelTaskEvaluator(audit, evaluationRuns, runner, git)
      if (config.executionMode !== 'sealed') baselineEvidence = new CampaignEvidenceStore(config.baselineEvidencePath ?? join(gitRoot, '.runtime', 'campaign-evidence.sqlite'))
      const campaignEvaluator = new CampaignEvaluator(activeCatalog, taskEvaluator, audit, {
        split,
        repetitions: config.repetitions,
      })
      evaluator = campaignEvaluator
      const modelDriver = registeredDriver ?? drivers.model(brandString<DriverId>(config.driverId))
      driver = modelDriver
      evaluationAuthorityAbort = new AbortController()
      const controller = evaluationAuthorityAbort
      userlandExecutor = createDockerUserlandExecutor(() => evaluationRuns, runner, controller.signal)
      const authority = {
        actor: brandString<AuditActorId>(config.markActor),
        policy: manifest.id,
        signal: controller.signal,
        alive: () => !controller.signal.aborted,
      }
      const request: GenerateOptions = {
        provider: llmProviderForDriver(config.identityDriverId),
        model: config.identityModelId,
        ...(config.evaluationSessionId === undefined ? {} : { sessionId: brandString<NonNullable<GenerateOptions['sessionId']>>(config.evaluationSessionId) }),
        messages: [],
        // Baseline mode validated both values at startup; other modes opt in by setting both.
        ...(config.baselineTemperature !== undefined && config.baselineMaxTokens !== undefined
          ? {
            temperature: config.baselineTemperature,
            maxTokens: config.baselineMaxTokens,
            ...(config.baselineSeed === undefined ? {} : { seed: config.baselineSeed }),
          }
          : {}),
      }
      const withProfileRequest = async <T>(
        root: string,
        profile: ModelHarnessProfile,
        body: (request: GenerateOptions, overlayTools: readonly IsolatedCallableUserlandTool[]) => Promise<T>,
      ): Promise<T> => {
        if (config.executionMode === 'baseline' && profile.context.maxOutputTokens !== undefined
          && config.baselineMaxTokens !== undefined && config.baselineMaxTokens > profile.context.maxOutputTokens) {
          throw new Error('baseline-config: maxTokens exceeds profile limit')
        }
        const overlay = await openIsolatedEvaluationOverlays({
          workspaceRoot: root,
          profile,
          policyClasses: { run_isolated: 'process' },
          ...(config.strictLinuxGuards ? { strictLinuxGuards: true } : {}),
          ...(userlandExecutor === undefined ? {} : { executor: userlandExecutor }),
          signal: controller.signal,
        })
        try {
          await overlay.assertPreStep()
          const result = await body({
            ...request,
            ...(config.executionMode === 'baseline' && baselineSessionId ? { sessionId: brandString<NonNullable<GenerateOptions['sessionId']>>(baselineSessionId) } : {}),
            ...(config.executionMode === 'baseline' || profile.context.maxOutputTokens === undefined ? {} : { maxTokens: profile.context.maxOutputTokens }),
            messages: [createMessage({
              role: 'system', source: { kind: 'system-prompt' },
              content: [{ type: 'text', text: overlay.systemText }],
            })],
          }, overlay.callableTools)
          await overlay.consultVerifiers(profile.digest)
          return result
        } finally {
          overlay.dispose()
        }
      }
      const evaluateProfile = async (root: string, profile: ModelHarnessProfile): Promise<CampaignKernelResult> => {
        const evaluationId = config.executionMode === 'baseline' ? campaignId : randomUUID()
        const result = await withProfileRequest(root, profile, (profileRequest, overlayTools) => {
          // The archived prompt is the treatment, identified by profile.digest. Hash the shared
          // conversation and generation settings, then inject the overlay only at task dispatch.
          const overlayMessages = profileRequest.messages
          const profiledEvaluator = {
            fingerprint: () => taskEvaluator.fingerprint(),
            evaluate(...args: Parameters<ModelTaskEvaluator['evaluate']>) {
              const [task, driver, plan, authority, options] = args
              return taskEvaluator.evaluate(task, driver, {
                ...plan, messages: [...overlayMessages, ...plan.messages],
              }, authority, options)
            },
          }
          const recordedEvaluator = new CampaignEvaluator(activeCatalog, profiledEvaluator, audit, {
            split, repetitions: config.repetitions,
            ...(baselineEvidence ? { evidence: { store: baselineEvidence, evaluationId, profileDigest: profile.digest } } : {}),
          })
          return recordedEvaluator.evaluateHeldPartitions(modelDriver, {
            ...profileRequest, messages: request.messages,
          }, authority, { userlandTools: overlayTools })
        })
        if (profile.digest === baselineDigest) {
          const files: { relativePath: string; digest: string; content: string }[] = []
          let bytes = 0
          for (const artifact of profile.artifacts) {
            if (!/^userland\/(prompts|skills)\/.+\.(txt|md)$/.test(artifact.path)) continue
            const path = join(root, artifact.path)
            const size = (await stat(path)).size
            if (size > 4096 || bytes + size > 16384 || files.length >= 8) continue
            const content = await readFile(path, 'utf8')
            if (createHash('sha256').update(content).digest('hex') !== artifact.digest) throw new Error('Proposer source digest changed')
            files.push({ relativePath: artifact.path, digest: artifact.digest, content })
            bytes += size
          }
          proposerFiles = files
        }
        return { ...result, profileDigest: profile.digest, ...(baselineEvidence ? { evaluationId } : {}) }
      }
      if (baselineEvidence && config.executionMode === 'baseline') {
        const evidence = baselineEvidence
        runBaseline = async (sessionId) => {
          baselineSessionId = sessionId
          const journalId = `baseline:${campaignId}`
          if (journal.readSteps().some(step => step.campaignId === journalId)) {
            throw new Error('baseline: evaluation already started; replay denied')
          }
          const active = pointer.active
          if (!active || active.profileDigest !== profileDigest) throw new Error('baseline: active profile changed')
          journal.appendStep(journalId, 1, 'baseline_start', { evaluationId: campaignId, profileDigest })
          try {
            const result = await profileStore.withSnapshot(profileDigest, join(profileStore.root, 'snapshots'), evaluateProfile)
            const rows = evidence.read(campaignId)
            if (!result.cost.complete || result.executions.completed !== result.executions.required
              || result.executions.errorOrUnsupported !== 0 || rows.length !== result.executions.required
              || rows.some(row => row.state !== 'completed' || (row.status !== 'pass' && row.status !== 'fail')
                || !row.cost?.complete || !row.usage || row.key.profileDigest !== profileDigest
                || row.key.comparison.planDigest !== result.comparison.planDigest
                || row.key.comparison.modelDigest !== result.comparison.modelDigest
                || row.key.comparison.evaluatorDigest !== result.comparison.evaluatorDigest)
              || rows.reduce((sum, row) => sum + (row.cost?.total ?? 0), 0) !== result.cost.total
              || rows.reduce((sum, row) => sum + (row.cost?.modelCalls ?? 0), 0) !== result.cost.modelCalls) {
              throw new Error('baseline: incomplete observed evaluation')
            }
            const receipt: BaselineReceipt = { evaluationId: campaignId, profileDigest, comparison: result.comparison,
              cost: result.cost, executions: result.executions, evidenceRecords: rows.length }
            journal.appendStep(journalId, 1, 'baseline_complete', { ...receipt })
            return receipt
          } catch (error) {
            const errorCode = error instanceof CampaignEvaluationError ? error.code : 'HOST_FAILURE'
            let cause: unknown = error
            let causeCode = 'UNKNOWN'
            for (let depth = 0; depth < 5 && cause && typeof cause === 'object'; depth++) {
              if ('code' in cause && typeof cause.code === 'string'
                && ['INVALID_REQUEST', 'BACKEND_DRIFT', 'UNSUPPORTED', 'UNSUPPORTED_OPTION'].includes(cause.code)) causeCode = cause.code
              cause = 'cause' in cause ? cause.cause : undefined
            }
            journal.appendStep(journalId, 1, 'baseline_interrupted', { evaluationId: campaignId, profileDigest, errorCode, causeCode })
            throw error
          }
        }
      }
      const sealed = config.sealedEvaluation
      if (sealed !== undefined) {
        const checkIds = new Set<string>()
        for (const check of sealed.regressionChecks ?? []) {
          const baseline = sealed.checkpoints.find(checkpoint => checkpoint.id === check.baselineCheckpointId)
          const candidate = sealed.checkpoints.find(checkpoint => checkpoint.id === check.candidateCheckpointId)
          if (checkIds.has(check.id) || !baseline || !candidate || baseline.id === candidate.id
            || baseline.profileDigest === candidate.profileDigest || baseline.taskRefDigest !== candidate.taskRefDigest) {
            throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-regression: invalid preregistered checkpoint pair')
          }
          checkIds.add(check.id)
        }
        sealedRunner = new SealedCheckpointRunner(activeCatalog, taskEvaluator, audit, {
          ...sealed, split, repetitions: config.repetitions,
          // The same per-check digest applySealedRegression asserts, bound to this host's suite.
          ...(sealed.regressionChecks === undefined ? {} : {
            decisionPolicyDigests: sealed.regressionChecks.map(check => sealedRegressionPolicyDigest(check, suiteDigest)),
          }),
        })
        const checkpointRunner = sealedRunner
        applySealedCheck = (checkId) => {
          if (!config.enabled || config.executionMode !== 'sealed') {
            throw new SealedSuiteError('VISIBILITY_DENIED', 'sealed-regression: enabled independent sealed host required')
          }
          const check = sealed.regressionChecks?.find(entry => entry.id === checkId)
          if (!check) throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-regression: check is not preregistered')
          return applySealedRegression(check, checkpointRunner, ledger, pointer, profileStore, suiteDigest)
        }
        runSealedCheckpoint = async (checkpointId) => {
          if (!config.enabled) throw new SealedSuiteError('VISIBILITY_DENIED', 'sealed-checkpoint: disabled')
          if (config.executionMode !== 'sealed') {
            throw new SealedSuiteError('VISIBILITY_DENIED', 'sealed-checkpoint: separate sealed host mode required')
          }
          const registration = sealed.checkpoints.find(entry => entry.id === checkpointId)
          if (!registration) throw new SealedSuiteError('SEALED_CHECKPOINT', 'sealed-checkpoint: unknown checkpoint id')
          return profileStore.withSnapshot(registration.profileDigest, join(profileStore.root, 'snapshots'), async (root, profile) => {
            if (identityKey(profile.identity) !== identityKey(identity)) {
              throw new SealedSuiteError('VISIBILITY_DENIED', 'sealed-checkpoint: profile belongs to another model')
            }
            const result = await withProfileRequest(root, profile, request => checkpointRunner.runCheckpoint(
              checkpointId, modelDriver, request, authority, profile.digest,
            ))
            return { ...result, profileDigest: profile.digest }
          })
        }
      }
      evaluateBaseline ??= async () => {
        const active = pointer.active
        if (!active) throw new Error('profile-evaluation: no active baseline')
        baselineDigest = active.profileDigest
        return profileStore.withSnapshot(baselineDigest, join(profileStore.root, 'snapshots'), evaluateProfile)
      }
      evaluatePatches ??= async (patches: readonly MergePatch[]) => {
        if (baselineDigest === undefined || pointer.active?.profileDigest !== baselineDigest) {
          throw new Error('profile-evaluation: missing or changed baseline')
        }
        return withCandidate(baselineDigest, patches, evaluateProfile)
      }
    }

    if (!evaluateBaseline || !evaluatePatches) {
      throw new Error('self-improving-start: provide driverId+catalogDirectory or SelfImprovingHostSeam evaluate hooks')
    }

    const runId = `run-${campaignId}`
    const auditRecord = driver
      ? auditRecordFor(driver, runId)
      : {
        runId,
        driverId: config.identityDriverId,
        origin: 'evaluation' as const,
        phase: 'started' as const,
        at: new Date().toISOString(),
        native: { engine: 'host-seam', version: '0.0.0' },
      }

    const deps: SelfImprovingCampaignDeps = {
      config: loopConfig,
      manifest,
      gitRoot,
      campaignId,
      ledger,
      pointer,
      profileStore,
      markCredential: createHostMarkCredential(config.markActor),
      journal,
      gateConfig: {
        rho: config.rho,
        ...(config.gateAblation !== undefined ? { ablation: config.gateAblation } : {}),
      },
      toolPreflight: async (worktreePath, patches) => {
        await access(worktreePath)
        if (baselineDigest === undefined) throw new Error('candidate-preflight: baseline profile is not established')
        await withCandidate(baselineDigest, patches, async (root, profile) => {
          await assertUserlandToolsPreflight(root, {
            profile,
            ...(userlandExecutor === undefined ? {} : { executor: userlandExecutor }),
            ...(evaluationAuthorityAbort === undefined ? {} : { signal: evaluationAuthorityAbort.signal }),
          })
        })
      },
      createProposer: (roundId, baseline, roundNumber) => {
        const view = evaluator
          ? evaluator.toProposerView(baseline)
          : {
            heldIn: { metrics: baseline.heldIn.metrics, failureTraces: baseline.heldIn.failureTraces ?? [] },
          }
        return new ProposerAdapter({
          manifest,
          gitRoot,
          roundId,
          evidence: mineFailures(view),
          editableFiles: proposerFiles,
          ...(driver !== undefined ? {
            modelDriver: driver,
            modelHook: createDefaultModelProposerHook({
              provider: llmProviderForDriver(config.identityDriverId),
              model: config.identityModelId,
              roundNumber,
              ...(config.evaluationSessionId === undefined ? {} : { sessionId: config.evaluationSessionId }),
              ...(config.proposerSeed === undefined ? {} : { seed: config.proposerSeed }),
              ...(config.proposerTemperature === undefined ? {} : { temperature: config.proposerTemperature }),
            }),
          } : {}),
        })
      },
      hooks: {
        evaluateBaseline,
        evaluatePatches,
        resolveCandidatePatches: (candidate, _index) => candidate.patches.map(patch => ({
          relativePath: patch.relativePath,
          content: patch.content,
        })),
        auditRecord,
        suiteDigest,
        profileDigest,
        materializeProfileRevision: nextRevision,
        driverVersion: driver ? driverVersionLabel(driver) : '0.0.0',
        driverFingerprint: driver ? driverFingerprint(driver) : '0'.repeat(64),
      },
    }

    return { deps, runSealedCheckpoint, applySealedRegression: applySealedCheck, runBaseline, dispose }
  } catch (error) {
    try { await dispose() }
    catch (cleanupError) { throw new AggregateError([error, cleanupError], 'Self-improving host setup and cleanup failed') }
    throw error
  }
}

export async function runBaselineFromHost(
  ctx: Context,
  config: SelfImprovingHarnessHostConfig,
  sessionId?: string,
): Promise<BaselineReceipt> {
  if (!config.enabled || config.executionMode !== 'baseline') throw new Error('baseline: enabled baseline host required')
  if (sessionId !== undefined && !/^[A-Za-z0-9_-]{1,200}$/.test(sessionId)) throw new Error('baseline: invalid session identity')
  const built = await buildSelfImprovingCampaignDeps(ctx, config)
  try { return await built.runBaseline(sessionId) }
  finally { await built.dispose() }
}

export async function startSelfImprovingCampaignFromHost(
  ctx: Context,
  config: SelfImprovingHarnessHostConfig,
  seam?: SelfImprovingHostSeam,
) {
  if (config.executionMode !== undefined && config.executionMode !== 'campaign') {
    throw new SealedSuiteError('VISIBILITY_DENIED', `self-improving-start: ${config.executionMode} host cannot run the ordinary campaign`)
  }
  const built = await buildSelfImprovingCampaignDeps(ctx, config, seam)
  try {
    return await runSelfImprovingCampaign(built.deps)
  }
  finally {
    await built.dispose()
  }
}

/**
 * Execute an independent checkpoint from a dedicated Loader host; never calls the optimizer.
 * @param ctx Host-owned driver, audit and admission services.
 * @param config Opt-in sealed execution mode and immutable checkpoint registration.
 * @param checkpointId Exact preregistered id; its stored profile is loaded without changing the active pointer.
 * @returns Content-free observed result; duplicate/interrupted queries are never replayed.
 */
export async function runSealedCheckpointFromHost(ctx: Context, config: SelfImprovingHarnessHostConfig, checkpointId: string) {
  if (!config.enabled) throw new SealedSuiteError('VISIBILITY_DENIED', 'sealed-checkpoint: disabled')
  if (config.executionMode !== 'sealed') {
    throw new SealedSuiteError('VISIBILITY_DENIED', 'sealed-checkpoint: separate sealed host mode required')
  }
  const built = await buildSelfImprovingCampaignDeps(ctx, config)
  try { return await built.runSealedCheckpoint(checkpointId) }
  finally { await built.dispose() }
}

/**
 * Apply one registered independent regression check from its durable receipts, without model calls.
 * @param ctx Host-owned admission, audit and driver registrations.
 * @param config Enabled independent mode and fixed checkpoint comparison registrations.
 * @param checkId Exact registered pair; no quality scores or consumption booleans are accepted.
 * @returns Keep or durable rollback; restart finishes a recorded transition without replaying queries.
 */
export async function applySealedRegressionFromHost(ctx: Context, config: SelfImprovingHarnessHostConfig, checkId: string) {
  if (!config.enabled || config.executionMode !== 'sealed') {
    throw new SealedSuiteError('VISIBILITY_DENIED', 'sealed-regression: enabled independent sealed host required')
  }
  const built = await buildSelfImprovingCampaignDeps(ctx, config)
  try { return await built.applySealedRegression(checkId) }
  finally { await built.dispose() }
}
