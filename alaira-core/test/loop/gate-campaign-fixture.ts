/**
 * A small campaign for gate tests, in the archived mode `alaira run` uses: every candidate is archived before it is
 * evaluated, and a promoted profile re-evaluates with the outcome its candidate had. Only symbols that predate gate
 * gamma-4 are imported, so the gamma-3 identity test can also run against the code before that change.
 */
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished } from '../harness.ts'
import { buildSurfaceManifest, loadHarnessProfile } from '../../src/profile/index.ts'
import { ExperimentLedger } from '../../src/ledger/ledger.ts'
import { createHostMarkCredential } from '../../src/ledger/marks.ts'
import type { GateConfig } from '../../src/gate/gate.ts'
import { ProposerAdapterError } from '../../src/proposer/index.ts'
import type { ProposerSession } from '../../src/proposer/contracts.ts'
import type { CampaignKernelResult } from '../../src/tasks/campaign-evaluator.ts'
import { ActiveHarnessPointer, ModelHarnessProfileStore, computeProfileDigest, pointerPath } from '../../src/userland/index.ts'
import { identityKey } from '../../src/userland/profile-store.ts'
import { SelfImprovingJournal, type MergePatch, type SelfImprovingCampaignDeps } from '../../src/loop/index.ts'
import { FileRoundStateStore } from '../../src/loop/round-state.ts'

export const zero = '0'.repeat(64)
export const BASE_PATH = 'userland/prompts/base.txt'
export const BASE_PROMPT = 'baseline prompt, long enough that a candidate can shrink it\n'

const sha256 = (bytes: string | Buffer): string => createHash('sha256').update(bytes).digest('hex')

/** What a scripted evaluation reports; the rest of the result is a fixed comparable plan. */
export interface ScriptedOutcome {
  readonly heldIn: number
  readonly heldOut: number
  readonly cost: number
}

export function kernelResult(outcome: ScriptedOutcome, profileDigest: string): CampaignKernelResult {
  return Object.freeze({
    cost: { unit: 'tokens' as const, total: outcome.cost, complete: true, modelCalls: 4 },
    comparison: { planDigest: zero, modelDigest: zero, nativeModelIdentity: { source: 'requested-only' as const }, evaluatorDigest: zero },
    executions: { required: 4, completed: 4, withinLimits: 4, errorOrUnsupported: 0 },
    driverVersion: '1.0.0',
    driverFingerprint: zero,
    seeds: { heldIn: zero, heldOut: zero, sealed: zero },
    heldIn: { metrics: { meanP: outcome.heldIn, cost: outcome.cost / 4, violations: 0 }, failureTraces: [] },
    heldOut: { metrics: { meanP: outcome.heldOut, cost: outcome.cost / 4, violations: 0 } },
    totalViolations: 0,
    profileDigest,
  })
}

export async function ownedTemp(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  onTestFinished(async () => {
    if (!root.includes(prefix.replace(/-$/, ''))) throw new Error('Refusing cleanup outside owned fixture')
    await rm(root, { recursive: true, force: true })
  })
  return root
}

const auditRecord = {
  runId: 'run-gate-campaign', driverId: 'driver-gate-campaign', origin: 'evaluation' as const, phase: 'completed' as const,
  at: '1970-01-01T00:00:00.000Z', native: { engine: 'scripted', version: '1.0.0', modelDigest: zero },
  usage: { inputTokens: 8, outputTokens: 4, latencyMs: 6 },
}

const identity = { driverId: 'driver-gate-campaign', modelId: 'model-gate-campaign' } as const

/** Store, pointer, ledger and journal shared by every campaign opened on one root. */
export interface GateWorld {
  readonly root: string
  readonly store: ModelHarnessProfileStore
  readonly pointer: ActiveHarnessPointer
  readonly ledger: ExperimentLedger
  readonly journal: SelfImprovingJournal
  readonly rootProfile: string
  /** Outcome of every archived profile, so a promoted profile re-evaluates as its candidate did. */
  readonly outcomes: Map<string, ScriptedOutcome>
}

export async function openGateWorld(root: string, rootOutcome: ScriptedOutcome): Promise<GateWorld> {
  await mkdir(join(root, 'userland', 'prompts'), { recursive: true })
  await writeFile(join(root, ...BASE_PATH.split('/')), BASE_PROMPT, 'utf8')
  const store = await ModelHarnessProfileStore.open(join(root, 'profiles'), root)
  const body = { version: 1 as const, identity, revision: 1, artifacts: [{ path: BASE_PATH, digest: sha256(BASE_PROMPT) }], context: {} }
  const profile = await store.register({ ...body, digest: computeProfileDigest(body) })
  const pointer = await ActiveHarnessPointer.open(pointerPath(join(root, 'profiles'), identityKey(identity)), store)
  await pointer.activate(profile.digest)
  const ledger = await ExperimentLedger.open(join(root, 'ledger.sqlite'), 512)
  onTestFinished(() => { ledger.close() })
  const journal = await SelfImprovingJournal.open(join(root, 'journal.sqlite'))
  onTestFinished(() => { journal.close() })
  return { root, store, pointer, ledger, journal, rootProfile: profile.digest, outcomes: new Map([[profile.digest, rootOutcome]]) }
}

let sourceCounter = 0

/** Archive the active profile with `patches` applied, from a private source directory, without activating it. */
async function archiveCandidate(world: GateWorld, patches: readonly MergePatch[]): Promise<string> {
  const base = await world.store.get(world.pointer.readCurrent()!.profileDigest)
  const files = await world.store.reduceVerifiedArtifacts(base.digest, new Map<string, Buffer>(), (map, artifact, bytes) => map.set(artifact.path, bytes))
  for (const patch of patches) files.set(patch.relativePath, Buffer.from(patch.content, 'utf8'))
  const source = join(world.root, `source-${++sourceCounter}`)
  for (const [path, bytes] of files) {
    await mkdir(join(source, ...path.split('/').slice(0, -1)), { recursive: true })
    await writeFile(join(source, ...path.split('/')), bytes)
  }
  const body = {
    version: 1 as const, identity: base.identity, revision: base.revision + 1, context: base.context,
    artifacts: [...files].sort(([a], [b]) => a.localeCompare(b)).map(([path, bytes]) => ({ path, digest: sha256(bytes) })),
  }
  return (await world.store.archive({ ...body, digest: computeProfileDigest(body) }, source)).digest
}

export interface GateCampaignOptions {
  readonly campaignId: string
  readonly gateConfig: GateConfig
  readonly candidateCount: number
  readonly maxRounds: number
  readonly tauPar: number
  /** Patches proposed in a round, one per candidate index. */
  readonly propose: (roundNumber: number) => readonly MergePatch[]
  /** Outcome of a candidate or merged patch set. */
  readonly outcome: (patches: readonly MergePatch[]) => ScriptedOutcome
  readonly roundState?: boolean
  /** Supply the trusted host's stored profile size, so gamma-4 can accept a smaller profile. */
  readonly profileBytes?: boolean
}

export function gateCampaignDeps(world: GateWorld, options: GateCampaignOptions): SelfImprovingCampaignDeps {
  const manifest = buildSurfaceManifest(loadHarnessProfile({
    version: 1, id: 'gate-campaign-fixture',
    surfaces: ['userland/prompts', 'userland/skills', 'userland/tools', 'userland/guards', 'userland/verifiers', 'userland/profiles'],
    fixed: { prompts: [], tools: [], guards: [] },
    budget: { maxFilesChanged: 8, maxDiffBytes: 16_384, maxFileBytes: 8192 },
  }))
  let activeRound = 1
  const proposer = (): ProposerSession => ({
    cost: { unit: 'tokens', total: 0, complete: true, modelCalls: 0 },
    async proposeCandidate(index: number) {
      const patch = options.propose(activeRound)[index - 1]
      if (!patch) throw new ProposerAdapterError('NO_PATCHES', 'missing scripted patch')
      const delta = [{ relativePath: patch.relativePath, diffBytes: patch.content.length }]
      return Object.freeze({
        candidateIndex: index, worktreePath: join(world.root, 'virtual'), delta, patches: [patch],
        audit: Object.freeze({ targetSignature: 'gate', surface: 'prompt' as const, expectedEffect: 'scripted', regressionRisks: [] }),
        admission: Object.freeze({ decision: 'allow' as const, reason: 'stub', changedFiles: delta }),
      })
    },
    async cancel() {},
  })
  return {
    config: { enabled: true, maxRounds: options.maxRounds, tauPar: options.tauPar, candidateCount: options.candidateCount, rho: options.gateConfig.rho },
    ...(options.roundState === true ? { roundState: new FileRoundStateStore(join(world.root, `round-state-${options.campaignId}`)) } : {}),
    manifest, gitRoot: world.root, campaignId: options.campaignId, ledger: world.ledger, pointer: world.pointer,
    profileStore: world.store, markCredential: createHostMarkCredential('kernel-host-gate-campaign'), journal: world.journal,
    gateConfig: options.gateConfig,
    createProposer: (roundId: string) => {
      activeRound = Number.parseInt(roundId.split('-r').pop() ?? '1', 10)
      return proposer()
    },
    mergeCandidates: async (_manifest, _gitRoot, _roundId, accepted) => Object.freeze({
      mergeId: sha256(JSON.stringify(accepted)), worktreePath: join(world.root, 'merge-virtual'), diffDigest: sha256(JSON.stringify(accepted)),
      delta: accepted.flatMap(row => row.patches.map(patch => ({ relativePath: patch.relativePath, diffBytes: patch.content.length }))),
      admission: Object.freeze({ decision: 'allow' as const, reason: 'stub-merge', changedFiles: [] }),
    }),
    hooks: {
      evaluateBaseline: async () => {
        const digest = world.pointer.readCurrent()!.profileDigest
        const outcome = world.outcomes.get(digest)
        if (outcome === undefined) throw new Error('fixture: active profile was never evaluated')
        return kernelResult(outcome, digest)
      },
      evaluatePatches: async patches => {
        const digest = await archiveCandidate(world, patches)
        const outcome = options.outcome(patches)
        world.outcomes.set(digest, outcome)
        return kernelResult(outcome, digest)
      },
      resolveCandidatePatches: (_candidate, index) => {
        const patch = options.propose(activeRound)[index - 1]
        return patch ? [patch] : []
      },
      ...(options.profileBytes === true ? {
        profileBytes: (digest: string) => world.store.reduceVerifiedArtifacts(digest, 0, (sum, _artifact, bytes) => sum + bytes.length),
      } : {}),
      auditRecord, suiteDigest: zero, profileDigest: world.rootProfile, evaluatedProfileIsArchived: true,
      driverVersion: '1.0.0', driverFingerprint: zero,
    },
  }
}

/** Ledger payloads and the deterministic part of the journal; record times and chained digests are excluded. */
export function decisionTranscript(world: GateWorld): string {
  const ledger = world.ledger.read().map(row => row.payload)
  const journal = world.journal.readSteps().map(({ step, roundNumber, payload }) => {
    const { digest: _digest, promotion: _promotion, promotionKey: _key, markDigest: _mark, ...rest } = payload
    return { step, roundNumber, ...rest }
  })
  return JSON.stringify({ ledger, journal })
}
