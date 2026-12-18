/**
 * Composition root for `alaira run` (ADR-D4): the only code that names concrete adapters. It takes the GPU lock,
 * writes the run manifest, opens journal, ledger, evidence and profile stores under the evaluator root, prepares the
 * candidate repository under the proposer root, runs Algorithm 1 with the DSH SDK evaluator, and writes the event
 * log and the offline report. The product process takes no part.
 *
 * DSH receives profiles through a Cordis system-prompt patch: prompts, closed-list components and, when the harness
 * profile sets `skillSurface`, `userland/skills/<name>/SKILL.md` as runtime skills. Other executable surfaces fail closed.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHostMarkCredential } from '../ledger/marks.ts'
import { ExperimentLedger } from '../ledger/ledger.ts'
import { buildSurfaceManifest, loadHarnessProfile } from '../profile/index.ts'
import { admitCandidateDiff } from '../profile/worktree.ts'
import { initFixtureGitRepo, removeUserlandFile, writeUserlandFile } from '../proposer/worktree.ts'
import { assertProposerSampling, type ProfilePatch } from '../proposer/contracts.ts'
import { campaignProposer } from './campaign-proposer.ts'
import { assertDisjointRoots } from '../proposer/root.ts'
import { DshSdkTaskEvaluator, type DshSdkEvaluateOptions } from '../hosts/dsh-sdk/index.ts'
import { OpenRouterTaskEvaluator } from '../hosts/openrouter/evaluator.ts'
import { collectDshProfile, dshArtifactRejection, dshProfileRejection } from '../hosts/dsh-sdk/profile-patch.ts'
import { loadTaskCatalog } from '../tasks/catalog.ts'
import { splitTaskCatalog } from '../tasks/partitions.ts'
import { CampaignEvaluator, campaignEvaluatorDigest, campaignPlanDigest, driverFingerprint, driverVersionLabel, type CampaignKernelResult } from '../tasks/campaign-evaluator.ts'
import { CampaignEvidenceStore } from '../tasks/campaign-evidence.ts'
import { isCampaignTaskConcurrency, type EvaluationRequestPort, type ModelDriverPort, type TaskEvaluatorPort } from '../tasks/ports.ts'
import { ActiveHarnessPointer, ModelHarnessProfileStore, computeProfileDigest, pointerPath } from '../userland/index.ts'
import { identityKey, sha256File } from '../userland/profile-store.ts'
import type { ModelHarnessProfile, UserlandArtifactRef } from '../userland/types.ts'
import { SelfImprovingJournal } from '../loop/journal.ts'
import { runSelfImprovingCampaign, type SelfImprovingRunResult } from '../loop/loop.ts'
import { explain } from '../loop/explain.ts'
import { JsonlEventSink } from '../events/jsonl-sink.ts'
import { guardedSink, type CampaignEventSink } from '../events/sink.ts'
import { parseEventLog } from '../events/log.ts'
import { renderCampaignReport } from '../events/report.ts'
import { readRunManifest, RunManifestSchema, runManifestDigest, writeRunManifest, type RunManifest } from '../events/manifest.ts'
import { RANDOM_IDS, SYSTEM_CLOCK } from '../stores/system-clock.ts'
import { FileRoundStateStore } from '../loop/round-state.ts'
import { acquireGpuLock, GpuLockError } from './gpu-lock.ts'
import type { LauncherConfig } from './config.ts'

export interface CampaignRunOutput {
  readonly result: SelfImprovingRunResult
  readonly campaignDir: string
  readonly manifestDigest: string
  readonly eventsPath: string
  readonly reportPath: string
  readonly profileBefore: string
  readonly profileAfter: string
}

export const PROFILE_PATCH_FORMAT = 'alaira-profile-v0'

/** Composition seams for tests and future hosts; production uses the DSH SDK evaluator. */
export interface CampaignRunSeams {
  readonly evaluator?: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, { readonly patches?: readonly string[] }>
  /** Only the embedding host can select a verified audited DSH deployment; never a CLI config key. */
  readonly auditedDshEvaluator?: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, DshSdkEvaluateOptions> & {
    /** The host accepts the immutable prompt patch directly. Existing hosts receive a patch file. */
    readonly acceptsCanonicalProfilePatch?: true
  }
  /** The embedding host supplies the base URL and credential for proposer requests. */
  readonly proposerTransport?: { readonly endpoint: string, readonly apiKey: string }
  /** Trusted audited deployments may request bounded session concurrency; ordinary CLI config stays serial. */
  readonly auditedTaskConcurrency?: number
  /** Extra event sinks (exporters such as alaira-otel), each guarded so a failure never reaches the campaign. */
  readonly sinks?: readonly CampaignEventSink[]
}

function filesUnder(root: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile()) out[relative(root, path).split(sep).join('/')] = readFileSync(path, 'utf8')
    }
  }
  walk(root)
  return out
}

function coreSourceDigest(): string {
  const root = fileURLToPath(new URL('../..', import.meta.url))
  const entries = ['src', 'bin', 'hosts-patches'].flatMap(directory =>
    Object.entries(filesUnder(join(root, directory))).map(([path, content]) => [directory + '/' + path, content] as const),
  ).sort(([left], [right]) => left.localeCompare(right))
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex')
}
function coreCommit(): string {
  const root = fileURLToPath(new URL('../..', import.meta.url))
  if (import.meta.url.endsWith('.js')) {
    try {
      const info: unknown = JSON.parse(readFileSync(join(root, 'build-provenance.json'), 'utf8'))
      const commit = info && typeof info === 'object' && 'sourceCommit' in info ? info.sourceCommit : undefined
      if (typeof commit === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) return commit.slice(0,12)
    } catch { /* Optional build provenance never substitutes for sourceDigest. */ }
    return 'unknown'
  }
  try {
    return execFileSync('git', ['-C', root, 'rev-parse', '--short=12', 'HEAD'], {
      encoding: 'utf8', stdio: ['ignore','pipe','ignore'],
    }).trim() || 'unknown'
  } catch { return 'unknown' }
}

/** Run one campaign described by `config`. Refuses unless `enabled: true` and a `run` block are present. */
export async function runCampaignFromConfig(config: LauncherConfig, seams: CampaignRunSeams = {}): Promise<CampaignRunOutput> {
  const run = config.run
  if (config.enabled !== true) throw new Error('alaira run: self-improvement is off; set "enabled": true to run rounds')
  if (run === undefined) throw new Error('alaira run: the "run" block is required')
  const sampling = run.proposer.kind === 'openrouter' ? run.proposer : undefined
  assertProposerSampling(sampling?.seed, sampling?.temperature)
  if (seams.auditedDshEvaluator !== undefined && (config.host.kind !== 'dsh-sdk' || seams.evaluator !== undefined)) {
    throw new Error('alaira run: audited DSH evaluation requires an exclusive DSH host evaluator')
  }
  const proposerTransport = seams.proposerTransport
  if (seams.auditedDshEvaluator !== undefined && run.proposer.kind !== 'scripted' && proposerTransport === undefined) {
    throw new Error('alaira run: audited campaigns with a model proposer require proposerTransport')
  }
  const maxConcurrentTasks = seams.auditedTaskConcurrency ?? 1
  if (!isCampaignTaskConcurrency(maxConcurrentTasks)
    || maxConcurrentTasks > 1 && seams.auditedDshEvaluator?.concurrentSessionIsolation !== true) {
    throw new Error('alaira run: concurrency requires an isolated audited DSH host')
  }
  await assertDisjointRoots(config.roots.evaluator, config.roots.proposer)
  const lock = acquireGpuLock(config.gpu.lockPath, `alaira campaign ${config.campaignId}`)
  const closers: (() => void)[] = [() => lock.release()]
  try {
    const campaignDir = join(config.roots.evaluator, 'campaigns', config.campaignId)
    await mkdir(campaignDir, { recursive: true, mode: 0o700 })
    const ownershipPath = join(campaignDir, '.controller.lock')
    if (resolve(config.gpu.lockPath) !== ownershipPath) {
      try {
        const ownership = acquireGpuLock(ownershipPath, `alaira controller ${config.campaignId}`)
        closers.push(() => ownership.release())
      } catch (error) {
        if (!(error instanceof GpuLockError)) throw error
        throw new Error(error.holder === null ? 'alaira run: unable to verify campaign ownership'
          : 'alaira run: campaign already has an active controller', { cause: error })
      }
    }
    const manifestPath = join(campaignDir, 'manifest.json')
    const existingManifest = await readRunManifest(manifestPath)
    // New campaigns default to v2 (a non-JSON answer is a model `fail`, not an evaluator error).
    // A manifest without the field predates that default and was recorded under v1: resuming it keeps v1.
    const recordedProtocol = existingManifest === null ? undefined : existingManifest.plan.outcomeProtocol ?? 'v1'
    const outcomeProtocol = run.outcomeProtocol ?? recordedProtocol ?? 'v2'
    if (recordedProtocol !== undefined && recordedProtocol !== outcomeProtocol) {
      throw new Error('run-manifest: outcome protocol changed since campaign start')
    }
    // The same rule for the model proposer's prompt: v2 for a new campaign, v1 for a manifest recorded before v2.
    const recordedPrompt = existingManifest?.proposer.kind === 'openrouter' ? existingManifest.proposer.prompt ?? 'v1' : undefined
    const proposerPrompt = run.proposer.kind === 'openrouter' ? run.proposer.prompt ?? recordedPrompt ?? 'v2' : undefined
    if (recordedPrompt !== undefined && proposerPrompt !== undefined && recordedPrompt !== proposerPrompt) {
      throw new Error('run-manifest: proposer prompt changed since campaign start')
    }
    const journal = await SelfImprovingJournal.open(join(campaignDir, 'journal.sqlite'))
    closers.push(() => journal.close())
    if (existingManifest === null && journal.readSteps().length > 0) {
      throw new Error('run-manifest: missing for an initialized campaign')
    }
    const repo = join(config.roots.proposer, config.campaignId, 'repo')
    let seedFiles: Record<string, string> | undefined
    const loadSeed = () => seedFiles ??= filesUnder(run.baseProfileDirectory)
    if (!existsSync(join(repo, '.git'))) {
      if (existingManifest !== null) throw new Error('run-workspace: candidate repository missing for an initialized campaign')
      const seed = loadSeed()
      await mkdir(repo, { recursive: true, mode: 0o700 })
      await initFixtureGitRepo(repo, seed)
    }

    const harnessProfile = loadHarnessProfile(JSON.parse(readFileSync(run.harnessProfile, 'utf8')))
    const manifest = buildSurfaceManifest(harnessProfile)
    const catalog = loadTaskCatalog(run.catalogDirectory)
    const split = splitTaskCatalog(catalog, { seed: run.partitionSeed })
    const identity = { driverId: run.identity.driverId, modelId: run.identity.modelId } as const

    const profilesRoot = join(config.roots.evaluator, 'profiles')
    const store = await ModelHarnessProfileStore.open(profilesRoot, repo)
    const ledger = await ExperimentLedger.open(join(config.roots.evaluator, 'ledger.sqlite'), 100_000)
    closers.push(() => ledger.close())
    const pointer = await ActiveHarnessPointer.open(pointerPath(profilesRoot, identityKey(identity)), store)
    if (pointer.readCurrent() === null) {
      if (existingManifest !== null) throw new Error('run-workspace: active pointer missing for an initialized campaign')
      const expectedTip = ledger.readTip().digest
      const artifacts = await Promise.all(Object.keys(loadSeed()).filter(path => path.startsWith('userland/')).sort()
        .map(async path => ({ path, digest: await sha256File(join(repo, ...path.split('/'))) })))
      const body = { version: 1 as const, identity, revision: 1, artifacts, context: {} }
      await pointer.activate((await store.register({ ...body, digest: computeProfileDigest(body) })).digest, undefined, {
        ledger, expectedTip, expectedActive: null,
      })
    }
    const profileBefore = pointer.readCurrent()!.profileDigest

    const evidence = new CampaignEvidenceStore(join(campaignDir, 'evidence.sqlite'))
    closers.push(() => evidence.close())

    const host = config.host
    const audited = seams.auditedDshEvaluator !== undefined
    const dshProfile = audited || seams.evaluator === undefined && host.kind === 'dsh-sdk'
    const evaluator = seams.auditedDshEvaluator ?? seams.evaluator ?? (host.kind === 'openrouter'
      ? new OpenRouterTaskEvaluator({ maxTokens: host.maxTokens, apiKey: () => process.env.OPENROUTER_API_KEY })
      : new DshSdkTaskEvaluator({
        launch: { nodePath: process.execPath, dshBin: host.command },
        workRoot: join(campaignDir, 'work'),
        // H2.4: delegation off, so the root session's usage is the whole cost.
        noDelegationPatch: fileURLToPath(new URL('../../hosts-patches/evaluation-no-delegation.cordis.patch.yml', import.meta.url)),
        ...(run.taskTokenBudget === undefined ? {} : { taskTokenBudget: run.taskTokenBudget }),
      }))
    // The audited evaluator enforces the budget in its host and keeps the stopped task's policy audit (see the
    // isolated audit's inputTokenBudget); the unaudited one closes DSH before the next call. An evaluator that does not enforce the configured per-task budget would silently spend past it.
    if (run.taskTokenBudget !== undefined && (evaluator as { readonly taskTokenBudget?: number }).taskTokenBudget !== run.taskTokenBudget) {
      throw new Error('run-config: the evaluator does not enforce run.taskTokenBudget')
    }
    const driver: ModelDriverPort = {
      metadata: { apiVersion: 1, id: identity.driverId, kind: 'model', tools: 'declarative', implementation: { name: config.host.kind, version: '1' } },
    }
    const request = { provider: config.model.provider, model: config.model.model, ...(run.maxTokens === undefined ? {} : { maxTokens: run.maxTokens }) }
    const authority = { signal: new AbortController().signal, alive: () => true }
    const audit = { read: async () => [] }
    // Neither built-in host supplies trusted policy receipts. Empty facts and provider completion metering are
    // not a zero-violation attestation. A trusted embedding fixture may still exercise the legacy contract.
    const gateConfig = { rho: config.gate.rho,
      // Gate gamma-4 is opt-in: kappa is passed only when configured, so gamma-3 manifests and digests do not change.
      ...(config.gate.kappa === undefined ? {} : { kappa: config.gate.kappa }),
      ...(audited ? { r2AuditCoverage: 'required' as const }
        : seams.evaluator === undefined ? { r2AuditCoverage: 'unavailable' as const } : {}),
    }

    const snapshots = join(profilesRoot, 'snapshots')
    const evaluatePreparedProfile = async (profileDigest: string, options: DshSdkEvaluateOptions): Promise<CampaignKernelResult> => {
      const evaluationId = `${config.campaignId}-ev-${RANDOM_IDS.next()}`
      const campaignEvaluator = new CampaignEvaluator(catalog, evaluator, audit, {
        split, repetitions: run.repetitions, outcomeProtocol, maxConcurrentTasks, ...(audited ? { requireTaskPolicyAudit: true as const } : {}), evidence: { store: evidence, evaluationId, profileDigest },
      })
      return campaignEvaluator.evaluateHeldPartitions(driver, request, authority, Object.freeze(options))
    }
    const evaluateSnapshotProfile = async (root: string, profile: ModelHarnessProfile): Promise<CampaignKernelResult> => {
      await mkdir(join(root, '.alaira'), { recursive: true })
      const patchPath = join(root, '.alaira', 'profile.json')
      const contents = Object.fromEntries(profile.artifacts.map(artifact => [artifact.path, readFileSync(join(root, ...artifact.path.split('/')), 'utf8')]))
      await writeFile(patchPath, JSON.stringify({ format: PROFILE_PATCH_FORMAT, profileDigest: profile.digest, files: contents }))
      return evaluatePreparedProfile(profile.digest, { patches: Object.freeze([patchPath]) })
    }
    const skillSurface = harnessProfile.skillSurface === true
    // budgetMeter shows the campaign budget, so only a campaign with one may carry it.
    const profileSurface = { skills: skillSurface, ...(run.taskTokenBudget === undefined ? {} : { taskTokenBudget: true }) }
    // The proposer checks candidates with this same fold (`dshProfileRejection`), so it refuses what this would throw on.
    const emptyPromptProjection = () => collectDshProfile(profileSurface)
    const addPrompt = (view: ReturnType<typeof emptyPromptProjection>, artifact: UserlandArtifactRef, bytes: Buffer) => {
      view.add(artifact.path, bytes)
      return view
    }
    const evaluateDshPromptProjection = async (digest: string, view: ReturnType<typeof emptyPromptProjection>): Promise<CampaignKernelResult> => {
      // Without skills the patch is byte-identical to the prompt-only patch.
      const text = view.finish()
      if (evaluator instanceof DshSdkTaskEvaluator || seams.auditedDshEvaluator?.acceptsCanonicalProfilePatch === true) {
        return evaluatePreparedProfile(digest, { canonicalProfilePatch: text })
      }
      // Existing trusted composition ports still consume paths; the concrete SDK takes an immutable string instead.
      await mkdir(snapshots, { recursive: true, mode: 0o700 })
      const root = await mkdtemp(join(snapshots, 'prompt-evaluation-'))
      try {
        const patch = join(root, 'profile.patch.yml')
        await writeFile(patch, text, { flag: 'wx', mode: 0o600 })
        return await evaluatePreparedProfile(digest, { patches: Object.freeze([patch]) })
      } finally { await rm(root, { recursive: true, force: true }) }
    }
    const evaluateArchivedBaseline = async (digest: string): Promise<CampaignKernelResult> => {
      if (!dshProfile) return store.withSnapshot(digest, snapshots, evaluateSnapshotProfile)
      return evaluateDshPromptProjection(digest, await store.reduceVerifiedArtifacts(digest, emptyPromptProjection(), addPrompt))
    }
    // A deletion leaves the file out of the snapshot and out of the next revision's artifact list, so neither the
    // archive nor the evaluator's projection carries it. The base revision keeps it, which is what rollback restores.
    const evaluateCandidate = (baseDigest: string, patches: readonly ProfilePatch[]) =>
      store.withSnapshot(baseDigest, snapshots, async (root, base) => {
        const artifacts = new Map(base.artifacts.map(artifact => [artifact.path, artifact.digest]))
        for (const patch of patches) {
          if (patch.delete !== true) await writeUserlandFile(root, patch.relativePath, patch.content, harnessProfile)
          else if (!artifacts.has(patch.relativePath) || !await removeUserlandFile(root, patch.relativePath, harnessProfile)) {
            throw new Error(`candidate-profile: cannot delete ${patch.relativePath}, which the base profile does not have`)
          }
        }
        const admission = await admitCandidateDiff(manifest, root, patches.map(patch => ({ relativePath: patch.relativePath, diffBytes: Buffer.byteLength(patch.content) })))
        if (admission.decision === 'deny') throw new Error(`candidate-profile: ${admission.reason}`)
        for (const patch of patches) {
          if (patch.delete === true) artifacts.delete(patch.relativePath)
          else artifacts.set(patch.relativePath, await sha256File(join(root, ...patch.relativePath.split('/'))))
        }
        const nextBody = { version: 1 as const, identity: base.identity, revision: base.revision + 1,
          artifacts: [...artifacts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([path, digest]) => ({ path, digest })), context: base.context }
        const candidate = { ...nextBody, digest: computeProfileDigest(nextBody) }
        if (!dshProfile) {
          const archived = await store.archive(candidate, root)
          return evaluateSnapshotProfile(root, archived)
        }
        const { profile, projection } = await store.archiveWithProjection(candidate, root, emptyPromptProjection(), addPrompt)
        return evaluateDshPromptProjection(profile.digest, projection)
      })

    const proposerConfig = run.proposer.kind === 'openrouter' ? { ...run.proposer, prompt: proposerPrompt ?? 'v2' } : run.proposer
    const createProposer = campaignProposer({
      proposerConfig, loop: config.loop, campaignId: config.campaignId, campaignDir,
      repo, manifest, harnessProfile, store, pointer, journal, proposerTransport,
      ...(run.taskTokenBudget === undefined ? {} : { taskTokenBudget: true }),
      ...(dshProfile ? {
        artifactRejection: (path: string, content: string) => dshArtifactRejection(path, content, profileSurface),
        profileRejection: (files: Iterable<readonly [string, Buffer]>) => dshProfileRejection(files, profileSurface),
      } : {}),
    })
    const planDigest = campaignPlanDigest(catalog.hash, split.splitsHash, run.repetitions, request, outcomeProtocol)
    const runManifest: RunManifest = {
      version: 1, campaignId: config.campaignId, createdAt: SYSTEM_CLOCK.now(),
      core: { commit: coreCommit(), version: '0.1.0', sourceDigest: coreSourceDigest() },
      host: { name: config.host.kind, version: config.host.kind === 'dsh-sdk' ? 'sdk' : 'chat-completions' },
      model: { provider: config.model.provider, model: config.model.model, identitySource: 'requested-only' },
      evaluator: { version: '1', fingerprint: campaignEvaluatorDigest(evaluator.fingerprint(), outcomeProtocol) },
      tasks: { catalogHash: catalog.hash, splitsHash: split.splitsHash, partitionSeed: run.partitionSeed },
      plan: { planDigest, repetitions: run.repetitions, ...(run.maxTokens === undefined ? {} : { maxTokens: run.maxTokens }),
        ...(outcomeProtocol === 'v1' ? {} : { outcomeProtocol }),
        ...(run.taskTokenBudget === undefined ? {} : { taskTokenBudget: run.taskTokenBudget }),
        ...(maxConcurrentTasks === 1 ? {} : { taskConcurrency: maxConcurrentTasks }),
        ...(run.evaluationOnly === true ? { evaluationOnly: true as const } : {}) },
      profile: { baseDigest: profileBefore },
      proposer: proposerConfig.kind === 'openrouter'
        ? (({ prompt: _ignored, ...recorded }) => ({
          ...recorded, temperature: proposerConfig.temperature ?? 0,
          // Only v2 is written, so a manifest recorded before the field existed keeps its digest.
          ...(proposerPrompt === 'v2' ? { prompt: 'v2' as const } : {}),
        }))(proposerConfig)
        : { kind: proposerConfig.kind },
      loop: config.loop, goal: run.goal, markActor: run.markActor,
      gate: { version: 'D10', rules: ['R1', 'R2', 'R3', 'R4', 'R5'], ...gateConfig },
      exporters: config.events?.jsonl === true ? ['jsonl'] : [],
    }
    const recordedManifest = existingManifest ?? runManifest
    if (existingManifest !== null) {
      if (recordedManifest.loop !== undefined || recordedManifest.proposer.kind === 'openrouter'
        || runManifest.proposer.kind === 'openrouter' || recordedManifest.plan.taskConcurrency !== undefined || maxConcurrentTasks > 1) {
        const identity = (value: RunManifest) => ({
          core: value.core, host: value.host, model: value.model, evaluator: value.evaluator,
          tasks: value.tasks, plan: value.plan, gate: value.gate, proposer: value.proposer,
          loop: value.loop, goal: value.goal, markActor: value.markActor, exporters: value.exporters,
        })
        if (JSON.stringify(identity(recordedManifest)) !== JSON.stringify(identity(RunManifestSchema.parse(runManifest)))) {
          throw new Error('proposer: configuration changed since campaign start')
        }
      }
    }
    const manifestDigest = existingManifest === null
      ? await writeRunManifest(manifestPath, runManifest)
      : runManifestDigest(recordedManifest)

    const eventsPath = join(campaignDir, 'events.jsonl')
    const sink = new JsonlEventSink(eventsPath)
    closers.push(() => sink.close())
    let baselineDigest: string | undefined
    const result = await runSelfImprovingCampaign({
      config: { enabled: true, ...config.loop, rho: config.gate.rho,
        ...(sampling?.seed === undefined ? {} : { proposerSeed: sampling.seed }),
        ...(sampling?.temperature === undefined ? {} : { proposerTemperature: sampling.temperature }),
        ...(run.evaluationOnly === true ? { evaluationOnly: true as const } : {}),
      },
      manifest, gitRoot: repo, campaignId: config.campaignId, ledger, pointer, profileStore: store,
      roundState: new FileRoundStateStore(join(campaignDir, 'round-state')),
      markCredential: createHostMarkCredential(run.markActor), journal, gateConfig,
      events: { sink: guardedSink([sink, ...(seams.sinks ?? [])]), ids: RANDOM_IDS },
      createProposer,
      hooks: {
        evaluateBaseline: async () => {
          baselineDigest = pointer.readCurrent()?.profileDigest
          if (baselineDigest === undefined) throw new Error('profile-evaluation: no active baseline')
          return evaluateArchivedBaseline(baselineDigest)
        },
        adoptRecordedBaseline: baseline => {
          const current = pointer.readCurrent()?.profileDigest
          if (baseline.profileDigest === undefined || baseline.profileDigest !== current) throw new Error('profile-evaluation: recorded baseline is not the active profile')
          baselineDigest = current
        },
        evaluatePatches: async patches => {
          if (baselineDigest === undefined || pointer.readCurrent()?.profileDigest !== baselineDigest) throw new Error('profile-evaluation: baseline changed')
          return evaluateCandidate(baselineDigest, patches)
        },
        resolveCandidatePatches: candidate => candidate.patches.map((patch): ProfilePatch => ({
          relativePath: patch.relativePath, content: patch.content, ...(patch.delete === true ? { delete: true as const } : {}),
        })),
        auditRecord: { runId: `run-${config.campaignId}`, driverId: identity.driverId, origin: 'evaluation', phase: 'started', at: SYSTEM_CLOCK.now(),
          native: { engine: config.host.kind, version: '1' } },
        suiteDigest: catalog.hash,
        profileDigest: profileBefore,
        evaluatedProfileIsArchived: true,
        // Gamma-4 "simpler": stored bytes summed from the verified archive, never from the proposer's report.
        ...(config.gate.kappa === undefined ? {} : {
          profileBytes: (digest: string) => store.reduceVerifiedArtifacts(digest, 0, (sum, _artifact, bytes) => sum + bytes.length),
        }),
        driverVersion: driverVersionLabel(driver),
        driverFingerprint: driverFingerprint(driver),
      },
    })
    sink.close()

    const profileAfter = pointer.active!.profileDigest
    const report = renderCampaignReport({
      campaignId: config.campaignId, goal: run.goal, events: parseEventLog(readFileSync(eventsPath, 'utf8')), ledger: ledger.read(),
      manifest: recordedManifest, profileBefore, profileAfter,
      lineages: profileAfter === profileBefore ? [] : [explain(profileAfter, { ledger, journal, evidence })],
      exporters: runManifest.exporters,
    })
    const reportPath = join(campaignDir, 'report.md')
    await writeFile(reportPath, report)
    if (!statSync(reportPath).isFile()) throw new Error('alaira run: report not written')
    return { result, campaignDir, manifestDigest, eventsPath, reportPath, profileBefore, profileAfter }
  } finally {
    for (const close of closers.reverse()) { try { close() } catch (_closeError) { /* Closing one adapter must not mask the result or skip other closers. */ } }
  }
}
