/**
 * Composition root for `alaira run` (ADR-D4): the only code that names concrete adapters. It takes the GPU lock,
 * writes the run manifest, opens journal, ledger, evidence and profile stores under the evaluator root, prepares the
 * candidate repository under the proposer root, runs Algorithm 1 with the DSH SDK evaluator, and writes the event
 * log and the offline report. The product process takes no part.
 *
 * Pending H2.5: how a profile revision reaches a real DSH runtime. Until that is decided, each evaluation passes the
 * profile as an `alaira-profile-v0` JSON file in the patch slot; a real DSH rejects it, so real-model runs fail closed.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHostMarkCredential } from '../ledger/marks.ts'
import { ExperimentLedger } from '../ledger/ledger.ts'
import { buildSurfaceManifest, loadHarnessProfile } from '../profile/index.ts'
import { admitCandidateDiff } from '../profile/worktree.ts'
import { createCandidateWorktree, extractWorktreeDelta, initFixtureGitRepo, writeUserlandFile } from '../proposer/worktree.ts'
import { mapWorktreeDelta, ProposerAdapterError, type ProposerSession, type ScriptedProposerPatch } from '../proposer/contracts.ts'
import { assertDisjointRoots } from '../proposer/root.ts'
import { DshSdkTaskEvaluator } from '../hosts/dsh-sdk/index.ts'
import { loadTaskCatalog } from '../tasks/catalog.ts'
import { splitTaskCatalog } from '../tasks/partitions.ts'
import { CampaignEvaluator, campaignPlanDigest, driverFingerprint, driverVersionLabel, type CampaignKernelResult } from '../tasks/campaign-evaluator.ts'
import { CampaignEvidenceStore } from '../tasks/campaign-evidence.ts'
import type { EvaluationRequestPort, ModelDriverPort, TaskEvaluatorPort } from '../tasks/ports.ts'
import { ActiveHarnessPointer, ModelHarnessProfileStore, computeProfileDigest, pointerPath } from '../userland/index.ts'
import { identityKey, sha256File } from '../userland/profile-store.ts'
import type { ModelHarnessProfile } from '../userland/types.ts'
import { SelfImprovingJournal } from '../loop/journal.ts'
import { runSelfImprovingCampaign, type SelfImprovingRunResult } from '../loop/loop.ts'
import type { MergePatch } from '../loop/merge-plan.ts'
import { explain } from '../loop/explain.ts'
import { JsonlEventSink } from '../events/jsonl-sink.ts'
import { guardedSink, type CampaignEventSink } from '../events/sink.ts'
import { parseEventLog } from '../events/log.ts'
import { renderCampaignReport } from '../events/report.ts'
import { writeRunManifest, type RunManifest } from '../events/manifest.ts'
import { SYSTEM_CLOCK } from '../stores/system-clock.ts'
import { acquireGpuLock } from './gpu-lock.ts'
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

function coreCommit(): string {
  try {
    const root = fileURLToPath(new URL('../..', import.meta.url))
    return execFileSync('git', ['-C', root, 'rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8' }).trim() || 'unknown'
  } catch { return 'unknown' }
}

/** Run one campaign described by `config`. Refuses unless `enabled: true` and a `run` block are present. */
export async function runCampaignFromConfig(config: LauncherConfig, seams: CampaignRunSeams = {}): Promise<CampaignRunOutput> {
  const run = config.run
  if (config.enabled !== true) throw new Error('alaira run: self-improvement is off; set "enabled": true to run rounds')
  if (run === undefined) throw new Error('alaira run: the "run" block is required')
  await assertDisjointRoots(config.roots.evaluator, config.roots.proposer)
  const lock = acquireGpuLock(config.gpu.lockPath, `alaira campaign ${config.campaignId}`)
  const closers: (() => void)[] = [() => lock.release()]
  try {
    const campaignDir = join(config.roots.evaluator, 'campaigns', config.campaignId)
    await mkdir(campaignDir, { recursive: true, mode: 0o700 })
    const repo = join(config.roots.proposer, config.campaignId, 'repo')
    const seedFiles = filesUnder(run.baseProfileDirectory)
    if (!existsSync(join(repo, '.git'))) {
      await mkdir(repo, { recursive: true, mode: 0o700 })
      await initFixtureGitRepo(repo, seedFiles)
    }

    const harnessProfile = loadHarnessProfile(JSON.parse(readFileSync(run.harnessProfile, 'utf8')))
    const manifest = buildSurfaceManifest(harnessProfile)
    const catalog = loadTaskCatalog(run.catalogDirectory)
    const split = splitTaskCatalog(catalog, { seed: run.partitionSeed })
    const identity = { driverId: run.identity.driverId, modelId: run.identity.modelId } as const

    const profilesRoot = join(config.roots.evaluator, 'profiles')
    const store = await ModelHarnessProfileStore.open(profilesRoot, repo)
    const pointer = await ActiveHarnessPointer.open(pointerPath(profilesRoot, identityKey(identity)), store)
    if (pointer.active === null) {
      const artifacts = await Promise.all(Object.keys(seedFiles).filter(path => path.startsWith('userland/')).sort()
        .map(async path => ({ path, digest: await sha256File(join(repo, ...path.split('/'))) })))
      const body = { version: 1 as const, identity, revision: 1, artifacts, context: {} }
      await pointer.activate((await store.register({ ...body, digest: computeProfileDigest(body) })).digest)
    }
    const profileBefore = pointer.active!.profileDigest

    const ledger = await ExperimentLedger.open(join(config.roots.evaluator, 'ledger.sqlite'), 100_000)
    closers.push(() => ledger.close())
    const journal = await SelfImprovingJournal.open(join(campaignDir, 'journal.sqlite'))
    closers.push(() => journal.close())
    const evidence = new CampaignEvidenceStore(join(campaignDir, 'evidence.sqlite'))
    closers.push(() => evidence.close())

    const evaluator = seams.evaluator ?? new DshSdkTaskEvaluator({
      launch: { nodePath: process.execPath, dshBin: config.host.command },
      workRoot: join(campaignDir, 'work'),
      // H2.4: delegation off, so the root session's usage is the whole cost.
      noDelegationPatch: fileURLToPath(new URL('../../hosts-patches/evaluation-no-delegation.cordis.patch.yml', import.meta.url)),
    })
    const driver: ModelDriverPort = {
      metadata: { apiVersion: 1, id: identity.driverId, kind: 'model', tools: 'declarative', implementation: { name: config.host.kind, version: '1' } },
    }
    const request = { provider: config.model.provider, model: config.model.model, ...(run.maxTokens === undefined ? {} : { maxTokens: run.maxTokens }) }
    const authority = { signal: new AbortController().signal, alive: () => true }
    const audit = { read: async () => [] }
    let evaluationCounter = 0

    const snapshots = join(profilesRoot, 'snapshots')
    const evaluateProfile = async (root: string, profile: ModelHarnessProfile): Promise<CampaignKernelResult> => {
      const patchPath = join(root, '.alaira', 'profile.json')
      await mkdir(join(root, '.alaira'), { recursive: true })
      const contents = Object.fromEntries(profile.artifacts.map(artifact => [artifact.path, readFileSync(join(root, ...artifact.path.split('/')), 'utf8')]))
      await writeFile(patchPath, JSON.stringify({ format: PROFILE_PATCH_FORMAT, profileDigest: profile.digest, files: contents }))
      const evaluationId = `${config.campaignId}-ev${++evaluationCounter}`
      const campaignEvaluator = new CampaignEvaluator(catalog, evaluator, audit, {
        split, repetitions: run.repetitions, evidence: { store: evidence, evaluationId, profileDigest: profile.digest },
      })
      const result = await campaignEvaluator.evaluateHeldPartitions(driver, request, authority, { patches: [patchPath] })
      return { ...result, profileDigest: profile.digest, evaluationId }
    }
    const withCandidate = <T>(baseDigest: string, patches: readonly MergePatch[], body: (root: string, profile: ModelHarnessProfile) => Promise<T>) =>
      store.withSnapshot(baseDigest, snapshots, async (root, base) => {
        for (const patch of patches) await writeUserlandFile(root, patch.relativePath, patch.content, harnessProfile)
        const admission = await admitCandidateDiff(manifest, root, patches.map(patch => ({ relativePath: patch.relativePath, diffBytes: Buffer.byteLength(patch.content) })))
        if (admission.decision === 'deny') throw new Error(`candidate-profile: ${admission.reason}`)
        const artifacts = new Map(base.artifacts.map(artifact => [artifact.path, artifact.digest]))
        for (const patch of patches) artifacts.set(patch.relativePath, await sha256File(join(root, ...patch.relativePath.split('/'))))
        const nextBody = { version: 1 as const, identity: base.identity, revision: base.revision + 1,
          artifacts: [...artifacts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([path, digest]) => ({ path, digest })), context: base.context }
        const candidate = { ...nextBody, digest: computeProfileDigest(nextBody) }
        await store.archive(candidate, root)
        return body(root, candidate)
      })

    const scripted = JSON.parse(readFileSync(run.proposer.patchesFile, 'utf8')) as { rounds: ScriptedProposerPatch[][] }
    const createProposer = (roundId: string, _baseline: CampaignKernelResult, roundNumber: number): ProposerSession => ({
      cost: { unit: 'tokens', total: 0, complete: true, modelCalls: 0 },
      async proposeCandidate(index) {
        const patch = scripted.rounds[roundNumber - 1]?.[index - 1]
        if (patch === undefined) throw new ProposerAdapterError('NO_PATCHES', 'scripted proposer: no patch for this slot')
        const handle = await createCandidateWorktree({ gitRoot: repo, roundId, candidateIndex: index, profile: harnessProfile })
        try {
          await writeUserlandFile(handle.worktreePath, patch.relativePath, patch.content, harnessProfile)
          const delta = mapWorktreeDelta(await extractWorktreeDelta(handle.worktreePath))
          const admission = await admitCandidateDiff(manifest, handle.worktreePath, delta)
          return {
            candidateIndex: index, worktreePath: handle.worktreePath, delta,
            patches: [{ relativePath: patch.relativePath, content: patch.content }],
            audit: { ...patch.audit, regressionRisks: [...patch.audit.regressionRisks] }, admission, cleanup: () => handle.cancel(),
          }
        } catch (error) { await handle.cancel(); throw error }
      },
      async cancel() {},
    })

    const planDigest = campaignPlanDigest(catalog.hash, split.splitsHash, run.repetitions, request)
    const runManifest: RunManifest = {
      version: 1, campaignId: config.campaignId, createdAt: SYSTEM_CLOCK.now(),
      core: { commit: coreCommit(), version: '0.1.0' },
      host: { name: config.host.kind, version: 'sdk' },
      model: { provider: config.model.provider, model: config.model.model, identitySource: 'requested-only' },
      evaluator: { version: '1', fingerprint: evaluator.fingerprint() },
      tasks: { catalogHash: catalog.hash, splitsHash: split.splitsHash, partitionSeed: run.partitionSeed },
      plan: { planDigest, repetitions: run.repetitions, ...(run.maxTokens === undefined ? {} : { maxTokens: run.maxTokens }) },
      profile: { baseDigest: profileBefore },
      proposer: { kind: run.proposer.kind },
      gate: { version: 'D10', rules: ['R1', 'R2', 'R3', 'R4', 'R5'], rho: config.gate.rho },
      exporters: config.events?.jsonl === true ? ['jsonl'] : [],
    }
    const manifestPath = join(campaignDir, 'manifest.json')
    const manifestDigest = existsSync(manifestPath)
      ? createHash('sha256').update(readFileSync(manifestPath)).digest('hex')
      : await writeRunManifest(manifestPath, runManifest)

    const eventsPath = join(campaignDir, 'events.jsonl')
    const sink = new JsonlEventSink(eventsPath)
    closers.push(() => sink.close())
    let baselineDigest: string | undefined
    const result = await runSelfImprovingCampaign({
      config: { enabled: true, maxRounds: config.loop.maxRounds, tauPar: config.loop.tauPar, candidateCount: config.loop.candidateCount, rho: config.gate.rho },
      manifest, gitRoot: repo, campaignId: config.campaignId, ledger, pointer, profileStore: store,
      markCredential: createHostMarkCredential(run.markActor), journal, gateConfig: { rho: config.gate.rho },
      events: { sink: guardedSink([sink, ...(seams.sinks ?? [])]) },
      createProposer,
      hooks: {
        evaluateBaseline: async () => {
          baselineDigest = pointer.active!.profileDigest
          return store.withSnapshot(baselineDigest, snapshots, evaluateProfile)
        },
        evaluatePatches: async patches => {
          if (baselineDigest === undefined || pointer.active?.profileDigest !== baselineDigest) throw new Error('profile-evaluation: baseline changed')
          return withCandidate(baselineDigest, patches, evaluateProfile)
        },
        resolveCandidatePatches: candidate => candidate.patches.map(patch => ({ relativePath: patch.relativePath, content: patch.content })),
        auditRecord: { runId: `run-${config.campaignId}`, driverId: identity.driverId, origin: 'evaluation', phase: 'started', at: SYSTEM_CLOCK.now(),
          native: { engine: config.host.kind, version: '1' } },
        suiteDigest: catalog.hash,
        profileDigest: profileBefore,
        materializeProfileRevision: async patches => withCandidate(pointer.active!.profileDigest, patches,
          async (root, candidate) => (await store.register(candidate, root)).digest),
        driverVersion: driverVersionLabel(driver),
        driverFingerprint: driverFingerprint(driver),
      },
    })
    sink.close()

    const profileAfter = pointer.active!.profileDigest
    const report = renderCampaignReport({
      campaignId: config.campaignId, goal: run.goal, events: parseEventLog(readFileSync(eventsPath, 'utf8')), ledger: ledger.read(),
      manifest: runManifest, profileBefore, profileAfter,
      lineages: profileAfter === profileBefore ? [] : [explain(profileAfter, { ledger, journal, evidence })],
      exporters: runManifest.exporters,
    })
    const reportPath = join(campaignDir, 'report.md')
    await writeFile(reportPath, report)
    if (!statSync(reportPath).isFile()) throw new Error('alaira run: report not written')
    return { result, campaignDir, manifestDigest, eventsPath, reportPath, profileBefore, profileAfter }
  } finally {
    for (const close of closers.reverse()) { try { close() } catch { /* best effort */ } }
  }
}
