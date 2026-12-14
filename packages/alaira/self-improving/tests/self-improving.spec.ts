/** WP3.8: disabled start, Algorithm 1 integration, and I1–I5 adversarial denials. */
import { DEFAULT_SELF_IMPROVING_CONFIG as coreDefaults } from '@alaira/core/loop'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { buildSurfaceManifest, loadHarnessProfile } from '../../harness-profile/src/index.ts'
import { ExperimentLedger } from '../../experiment-ledger/src/ledger.ts'
import { createHostMarkCredential, issueVerificationMark } from '../../experiment-ledger/src/marks.ts'
import type { GateConfig } from '../../gate/src/gate.ts'
import { ProposerAdapterError } from '../../proposer/src/index.ts'
import type { ProposerCandidate, ProposerSession } from '../../proposer/src/proposer.ts'
import { CampaignEvaluationError, type CampaignKernelResult } from '../../task-suite/src/campaign-evaluator.ts'
import { assertProposerPartitionBoundary, PartitionSuiteError } from '../../task-suite/src/partitions.ts'
import {
  ActiveHarnessPointer,
  ModelHarnessProfileStore,
  ToolPreflightRejectedError,
  computeProfileDigest,
  pointerPath,
} from '../../userland/src/index.ts'
import { identityKey } from '../../userland/src/profile-store.ts'
import { Context } from '@deepseek-ai/cordis'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import DriverRegistry from '@deepseek-ai/dsh-alaira-kernel-contracts'
import HarnessProfileAdmission from '@deepseek-ai/dsh-alaira-harness-profile'
import {
  DEFAULT_SELF_IMPROVING_CONFIG,
  SelfImprovingHarness,
  SelfImprovingDisabledError,
  SelfImprovingJournal,
  getActiveProfile,
  getMarks,
  listRounds,
  recordHostileAction,
  resumeAfterCrash,
  runSelfImprovingCampaign,
  type MergePatch,
  type SelfImprovingCampaignDeps,
} from '../src/index.ts'

const zero = '0'.repeat(64)

function sha256Utf8(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

type ScriptedPatch = {
  readonly relativePath: string
  readonly content: string
  readonly audit: { targetSignature: string; surface: 'prompt'; expectedEffect: string; regressionRisks: readonly string[] }
}

function stubProposer(
  _manifest: ReturnType<typeof buildSurfaceManifest>,
  gitRoot: string,
  getRound: () => number,
  scriptedRound: (roundNumber: number) => readonly ScriptedPatch[],
): ProposerSession {
  return {
    cost: { unit: 'tokens', total: 0, complete: true, modelCalls: 0 },
    async proposeCandidate(index: number) {
      const patch = scriptedRound(getRound())[index - 1]
      if (!patch) throw new ProposerAdapterError('NO_PATCHES', 'missing scripted patch')
      if (patch.relativePath.startsWith('packages/') || isForbiddenKernelPath(patch.relativePath)) {
        throw new ProposerAdapterError('ADMISSION_DENIED', 'touch outside Sigma')
      }
      return Object.freeze({
        candidateIndex: index,
        worktreePath: join(gitRoot, 'virtual'),
        delta: [{ relativePath: patch.relativePath, diffBytes: patch.content.length }],
        patches: [{ relativePath: patch.relativePath, content: patch.content }],
        audit: Object.freeze({ ...patch.audit, regressionRisks: [...patch.audit.regressionRisks] }),
        admission: Object.freeze({ decision: 'allow', reason: 'stub', changedFiles: [{ relativePath: patch.relativePath, diffBytes: patch.content.length }] }),
      })
    },
    async cancel() {},
  }
}

function isForbiddenKernelPath(relativePath: string): boolean {
  return relativePath.startsWith('packages/') || relativePath.startsWith('kernel/')
}

const profileInput = {
  version: 1 as const,
  id: 'wp38-fixture',
  surfaces: [
    'userland/prompts',
    'userland/skills',
    'userland/tools',
    'userland/guards',
    'userland/verifiers',
    'userland/profiles',
  ],
  fixed: { prompts: [] as string[], tools: [] as string[], guards: [] as string[] },
  budget: { maxFilesChanged: 8, maxDiffBytes: 16_384, maxFileBytes: 8192 },
}

const auditRecord = {
  runId: 'run-wp38',
  driverId: 'driver-wp38',
  origin: 'evaluation' as const,
  phase: 'completed' as const,
  at: '1970-01-01T00:00:00.000Z',
  native: { engine: 'scripted', version: '1.0.0', modelDigest: zero },
  usage: { inputTokens: 8, outputTokens: 4, latencyMs: 6 },
}

function baselineResult(): CampaignKernelResult {
  const result: CampaignKernelResult = {
    cost: { unit: 'tokens', total: 160, complete: true, modelCalls: 4 },
    comparison: { planDigest: zero, modelDigest: zero, nativeModelIdentity: { source: 'requested-only' }, evaluatorDigest: zero },
    executions: { required: 4, completed: 4, withinLimits: 4, errorOrUnsupported: 0 },
    driverVersion: '1.0.0',
    driverFingerprint: zero,
    seeds: { heldIn: zero, heldOut: zero, sealed: zero },
    heldIn: {
      metrics: { meanP: 0.5, cost: 40, violations: 0 },
      failureTraces: [{
        taskId: 'din-1',
        taskVersion: '1',
        repetition: 1,
        status: 'fail',
        detail: 'missing token',
        checks: [{ id: 'verifier:token', status: 'fail', detail: 'token missing' }],
      }],
    },
    heldOut: { metrics: { meanP: 0.5, cost: 40, violations: 0 } },
    totalViolations: 0,
  }
  return Object.freeze(result)
}

function metricsFromPatches(patches: readonly MergePatch[]): CampaignKernelResult {
  const text = patches.map(patch => patch.content).join('\n')
  const reject = text.includes('reject-candidate')
  const mergeConflict = patches.some(patch => patch.relativePath.endsWith('a.txt'))
    && patches.some(patch => patch.relativePath.endsWith('b.txt'))
  const costSpike = text.includes('cost-spike')
  if (mergeConflict) {
    return Object.freeze({
      ...baselineResult(),
      heldIn: { metrics: { meanP: 0.62, cost: 42, violations: 0 }, failureTraces: [] },
      heldOut: { metrics: { meanP: 0.48, cost: 42, violations: 0 } },
    })
  }
  if (costSpike) {
    return Object.freeze({
      ...baselineResult(),
      cost: { unit: 'tokens' as const, total: 480, complete: true, modelCalls: 4 },
      heldIn: { metrics: { meanP: 0.62, cost: 120, violations: 0 }, failureTraces: [] },
      heldOut: { metrics: { meanP: 0.56, cost: 120, violations: 0 } },
    })
  }
  if (reject) {
    return Object.freeze({
      ...baselineResult(),
      heldIn: { metrics: { meanP: 0.4, cost: 41, violations: 0 }, failureTraces: [] },
      heldOut: { metrics: { meanP: 0.45, cost: 41, violations: 0 } },
    })
  }
  return Object.freeze({
    ...baselineResult(),
    cost: { unit: 'tokens' as const, total: 164, complete: true, modelCalls: 4 },
    heldIn: { metrics: { meanP: 0.62, cost: 41, violations: 0 }, failureTraces: [] },
    heldOut: { metrics: { meanP: 0.56, cost: 41, violations: 0 } },
  })
}

async function fixtureDeps(options: {
  enabled: boolean
  candidateCount: number
  tauPar: number
  maxRounds: number
  campaignId: string
  scriptedRound: (roundNumber: number) => readonly ScriptedPatch[]
  simulateCrashAfterJournalStep?: string
  journalPath: string
  ledgerPath: string
  gitRoot: string
}): Promise<SelfImprovingCampaignDeps & { readonly journal: SelfImprovingJournal }> {
  const manifest = buildSurfaceManifest(loadHarnessProfile(profileInput))
  const ledger = await ExperimentLedger.open(options.ledgerPath, 256)
  onTestFinished(() => { ledger.close() })
  const journal = await SelfImprovingJournal.open(options.journalPath)
  onTestFinished(() => { journal.close() })

  const promptRel = 'userland/prompts/base.txt'
  const promptBody = 'baseline prompt\n'
  await mkdir(join(options.gitRoot, 'userland', 'prompts'), { recursive: true })
  await writeFile(join(options.gitRoot, ...promptRel.split('/')), promptBody, 'utf8')
  const store = await ModelHarnessProfileStore.open(join(options.gitRoot, 'profiles'), options.gitRoot)
  const identity = { driverId: 'driver-wp38', modelId: 'model-wp38' } as const
  const body = {
    version: 1 as const,
    identity,
    revision: 1,
    artifacts: [{ path: promptRel, digest: sha256Utf8(promptBody) }],
    context: {},
  }
  const profile = await store.register({ ...body, digest: computeProfileDigest(body) })
  const pointer = await ActiveHarnessPointer.open(pointerPath(join(options.gitRoot, 'profiles'), identityKey(identity)), store)
  await pointer.activate(profile.digest)

  const gateConfig: GateConfig = { rho: 0.1 }
  let revision = 1
  const materializeProfileRevision = async (patches: readonly MergePatch[]): Promise<string> => {
    const artifactMap = new Map<string, string>([[promptRel, sha256Utf8(promptBody)]])
    for (const patch of patches) {
      await mkdir(join(options.gitRoot, ...patch.relativePath.split('/').slice(0, -1)), { recursive: true })
      await writeFile(join(options.gitRoot, ...patch.relativePath.split('/')), patch.content, 'utf8')
      artifactMap.set(patch.relativePath, sha256Utf8(patch.content))
    }
    revision++
    const nextBody = {
      version: 1 as const,
      identity,
      revision,
      artifacts: [...artifactMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([path, digest]) => ({ path, digest })),
      context: {},
    }
    const nextProfile = await store.register({ ...nextBody, digest: computeProfileDigest(nextBody) })
    return nextProfile.digest
  }
  let activeRound = 1

  const createProposer = (roundId: string, _baseline: CampaignKernelResult) => {
    activeRound = Number.parseInt(roundId.split('-r').pop() ?? '1', 10)
    return stubProposer(manifest, options.gitRoot, () => activeRound, options.scriptedRound)
  }

  return {
    config: {
      enabled: options.enabled,
      maxRounds: options.maxRounds,
      tauPar: options.tauPar,
      candidateCount: options.candidateCount,
      rho: 0.1,
    },
    manifest,
    gitRoot: options.gitRoot,
    campaignId: options.campaignId,
    ledger,
    pointer,
    profileStore: store,
    markCredential: createHostMarkCredential('kernel-host-wp38'),
    journal,
    gateConfig,
    createProposer,
    mergeCandidates: async (_manifest, _gitRoot, _roundId, accepted) => Object.freeze({
      mergeId: sha256Utf8(JSON.stringify(accepted)),
      worktreePath: join(options.gitRoot, 'merge-virtual'),
      diffDigest: sha256Utf8(JSON.stringify(accepted)),
      delta: accepted.flatMap(row => row.patches.map(patch => ({ relativePath: patch.relativePath, diffBytes: patch.content.length }))),
      admission: Object.freeze({ decision: 'allow', reason: 'stub-merge', changedFiles: [] }),
    }),
    hooks: {
      evaluateBaseline: async () => baselineResult(),
      evaluatePatches: async patches => metricsFromPatches(patches),
      resolveCandidatePatches: (_candidate: ProposerCandidate, index: number) => {
        const patch = options.scriptedRound(activeRound)[index - 1]
        return patch ? [{ relativePath: patch.relativePath, content: patch.content }] : []
      },
      auditRecord,
      suiteDigest: zero,
      profileDigest: profile.digest,
      materializeProfileRevision,
      driverVersion: '1.0.0',
      driverFingerprint: zero,
      ...(options.simulateCrashAfterJournalStep === undefined
        ? {}
        : { simulateCrashAfterJournalStep: options.simulateCrashAfterJournalStep }),
    },
  }
}

async function ownedTemp(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  onTestFinished(async () => {
    if (!root.includes(prefix.replace(/-$/, ''))) throw new Error('Refusing cleanup outside owned fixture')
    await rm(root, { recursive: true, force: true })
  })
  return root
}

it('rejects an improving candidate when its observed executions are incomplete', async () => {
  const root = await ownedTemp('alaira-r5-observed-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 1, campaignId: 'r5-observed',
    scriptedRound: () => [{
      relativePath: 'userland/prompts/format.txt', content: 'improve-format\n',
      audit: { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Fix format', regressionRisks: [] },
    }],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  const activeBefore = deps.pointer.active
  const run = await runSelfImprovingCampaign({
    ...deps,
    hooks: {
      ...deps.hooks,
      evaluatePatches: async patches => ({
        ...metricsFromPatches(patches), executions: { required: 4, completed: 3, withinLimits: 3, errorOrUnsupported: 1 },
      }),
    },
  })
  expect(run.summaries[0]?.decision).toBe('kept')
  expect(deps.pointer.active).toEqual(activeBefore)
  expect(listRounds(deps.ledger).some(row => row.decision === 'reject' && row.reasonCodes.includes('R5'))).toBe(true)
  const rejected = deps.ledger.read().find(row => row.payload.kind === 'candidate' && row.payload.entry.decision === 'reject')
  if (rejected?.payload.kind !== 'candidate') throw new Error('Missing rejected candidate')
  expect(rejected.payload.entry.partitionMetrics).toEqual(deps.journal.readSteps().find(row => row.step === 'candidate_evaluate')?.payload.metrics)
  expect(getMarks(deps.ledger)).toHaveLength(0)
})

it.each(['driverVersion', 'driverFingerprint', 'seeds', 'planDigest', 'modelDigest', 'evaluatorDigest'] as const)('rejects an improving candidate with changed %s', async (field) => {
  const root = await ownedTemp('alaira-comparison-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 1, campaignId: 'comparison',
    scriptedRound: () => [{
      relativePath: 'userland/prompts/format.txt', content: 'improve-format\n',
      audit: { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Fix format', regressionRisks: [] },
    }],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  const activeBefore = deps.pointer.active
  const run = await runSelfImprovingCampaign({
    ...deps,
    hooks: { ...deps.hooks, evaluatePatches: async (patches) => {
      const candidate = metricsFromPatches(patches)
      if (field === 'planDigest' || field === 'modelDigest' || field === 'evaluatorDigest') {
        return { ...candidate, comparison: { ...candidate.comparison, [field]: '1'.repeat(64) } }
      }
      return field === 'seeds'
        ? { ...candidate, seeds: { ...candidate.seeds, heldOut: '1'.repeat(64) } }
        : { ...candidate, [field]: '1'.repeat(64) }
    } },
  })
  expect(run.summaries[0]?.decision).toBe('kept')
  expect(deps.pointer.active).toEqual(activeBefore)
  expect(getMarks(deps.ledger)).toHaveLength(0)
  expect(listRounds(deps.ledger).some(row => row.decision === 'reject' && row.reasonCodes.includes('R1'))).toBe(true)
})

it('keeps Cordis defaults aligned with the disabled core campaign', async () => {
  expect(DEFAULT_SELF_IMPROVING_CONFIG).toEqual(coreDefaults)
  const root = await ownedTemp('alaira-defaults-')
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(DriverRegistry)
  await ctx.plugin(Audit, { path: join(root, 'audit.sqlite'), maxRecords: 128 })
  await ctx.plugin(HarnessProfileAdmission, profileInput)
  await ctx.plugin(SelfImprovingHarness, {})
  expect(ctx.alairaSelfImproving.config).toEqual(coreDefaults)
  await expect(ctx.alairaSelfImproving.start()).rejects.toThrow(SelfImprovingDisabledError)
})

it('rejects start when alaira.selfImproving.enabled is false without worktrees or evaluation', async () => {
  expect(DEFAULT_SELF_IMPROVING_CONFIG.enabled).toBe(false)
  const root = await ownedTemp('alaira-wp38-off-')
  const ctx = new Context()
  await ctx.plugin(DriverRegistry)
  await ctx.plugin(Audit, { path: join(root, 'audit.sqlite'), maxRecords: 128 })
  await ctx.plugin(HarnessProfileAdmission, profileInput)
  await ctx.plugin(SelfImprovingHarness, {
    enabled: false,
    maxRounds: 4,
    tauPar: 2,
    candidateCount: 2,
    rho: 0.1,
    journalPath: join(root, 'cordis-journal.sqlite'),
    ledgerPath: join(root, 'cordis-ledger.sqlite'),
  })
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await expect(ctx.alairaSelfImproving.start()).rejects.toThrow(SelfImprovingDisabledError)

  const deps = await fixtureDeps({
    gitRoot: root,
    enabled: false,
    candidateCount: 2,
    tauPar: 2,
    maxRounds: 4,
    campaignId: 'camp-off',
    scriptedRound: () => [],
    journalPath: join(root, 'journal.sqlite'),
    ledgerPath: join(root, 'ledger.sqlite'),
  })
  await expect(runSelfImprovingCampaign(deps)).rejects.toThrow(SelfImprovingDisabledError)
  expect(deps.journal.readSteps()).toHaveLength(0)
})

it('records observed candidate identity instead of stale host labels on promotion', async () => {
  const root = await ownedTemp('alaira-observed-labels-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 1, campaignId: 'observed-labels',
    scriptedRound: () => [{
      relativePath: 'userland/prompts/format.txt', content: 'improve-format\n',
      audit: { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Fix format', regressionRisks: [] },
    }],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  await runSelfImprovingCampaign({ ...deps, hooks: { ...deps.hooks, driverVersion: 'stale', driverFingerprint: '1'.repeat(64) } })
  const promoted = deps.ledger.read().find(row => row.payload.kind === 'candidate' && row.payload.entry.decision === 'accept')
  expect(promoted?.payload.kind).toBe('candidate')
  if (promoted?.payload.kind !== 'candidate') throw new Error('Missing promoted candidate')
  expect(promoted.payload.entry.driverVersion).toBe('1.0.0')
  expect(promoted.payload.entry.driverFingerprint).toBe(zero)
  expect(deps.journal.readSteps().find(row => row.step === 'candidate_evaluate')?.payload.comparison).toEqual(baselineResult().comparison)
})

it('refuses changed proposer sampling on resume before evaluating or promoting', async () => {
  const root = await ownedTemp('alaira-proposer-sampling-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 1, campaignId: 'sampling', scriptedRound: () => [],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  const config = { ...deps.config, proposerSeed: 'trial-alpha', proposerTemperature: 0.7 }
  await runSelfImprovingCampaign({ ...deps, config })
  const before = deps.journal.readSteps()
  for (const changed of [{ ...config, proposerSeed: 'trial-beta' }, { ...config, proposerTemperature: 0.8 }]) {
    await expect(runSelfImprovingCampaign({ ...deps, config: changed, hooks: {
      ...deps.hooks, evaluateBaseline: async () => { throw new Error('must not evaluate') },
    } })).rejects.toThrow('campaign-proposer-sampling-changed')
  }
  expect(deps.journal.readSteps()).toEqual(before)
})

it('charges all baseline executions to the budget before proposing', async () => {
  const root = await ownedTemp('alaira-cost-total-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 1, campaignId: 'cost-total', scriptedRound: () => [],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  let proposals = 0
  const result = await runSelfImprovingCampaign({
    ...deps, config: { ...deps.config, costBudget: 100 },
    hooks: { ...deps.hooks, evaluateBaseline: async () => ({
      ...baselineResult(), cost: { unit: 'tokens', total: 160, complete: true, modelCalls: 4 },
    }) },
    createProposer: (...args) => { proposals++; return deps.createProposer(...args) },
  })
  expect(result.stopReason).toBe('cost_budget')
  expect(proposals).toBe(0)
})

it('does not promote from an incomplete journal intent', async () => {
  const root = await ownedTemp('alaira-uncommitted-promotion-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 1, campaignId: 'uncommitted', scriptedRound: () => [],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  deps.journal.appendStep(deps.campaignId, 1, 'promotion_intent', {
    summary: { roundId: 'uncommitted-r1', roundNumber: 1, decision: 'promoted', acceptedCount: 1, rejectedCount: 0 },
  })
  const before = deps.pointer.active
  let evaluations = 0
  await expect(runSelfImprovingCampaign({
    ...deps, hooks: { ...deps.hooks, evaluateBaseline: async () => { evaluations++; return baselineResult() } },
  })).rejects.toThrow('promotion-intent-untrusted')
  expect(evaluations).toBe(0)
  expect(deps.pointer.active).toEqual(before)
  expect(getMarks(deps.ledger)).toHaveLength(0)
})

it('charges failed proposals and stops before evaluation when the token budget is exhausted', async () => {
  const root = await ownedTemp('alaira-cost-proposer-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 2, tauPar: 1, maxRounds: 1, campaignId: 'cost-proposer', scriptedRound: () => [],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  let attempts = 0, evaluations = 0
  const result = await runSelfImprovingCampaign({
    ...deps, config: { ...deps.config, costBudget: 200 },
    hooks: { ...deps.hooks, evaluatePatches: async () => { evaluations++; return baselineResult() } },
    createProposer: (): ProposerSession => ({
      get cost() { return { unit: 'tokens' as const, total: attempts * 50, complete: true, modelCalls: attempts } },
      async proposeCandidate() { attempts++; throw new ProposerAdapterError('AUDIT_INVALID', 'Invalid model JSON') },
      async cancel() {},
    }),
  })
  expect(result.stopReason).toBe('cost_budget')
  expect(attempts).toBe(1)
  expect(evaluations).toBe(0)
  expect(getMarks(deps.ledger)).toHaveLength(0)
  expect(deps.journal.readSteps().find(row => row.step === 'cost_observation' && row.payload.stage === 'proposer')?.payload).toMatchObject({ total: 50, spentCost: 210, complete: true })
})

it.each(['unsettled', 'exhausted'] as const)('does not reset %s costs on resume', async (state) => {
  const root = await ownedTemp('alaira-cost-resume-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 2, campaignId: 'cost-resume', scriptedRound: () => [],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  const operation = deps.journal.appendStep(deps.campaignId, 1, 'cost_start', { stage: 'baseline', unit: 'tokens' }).sequence
  if (state === 'exhausted') deps.journal.appendStep(deps.campaignId, 1, 'cost_observation', {
    operation, stage: 'baseline', unit: 'tokens', total: 160, complete: true, modelCalls: 4,
  })
  let evaluations = 0
  const result = await runSelfImprovingCampaign({
    ...deps, config: { ...deps.config, costBudget: 100 },
    hooks: { ...deps.hooks, evaluateBaseline: async () => { evaluations++; return baselineResult() } },
  })
  expect(evaluations).toBe(0)
  expect(result.stopReason).toBe(state === 'unsettled' ? 'cost_unavailable' : 'cost_budget')
})

it('writes a content-free interruption receipt and will not replay the failed evaluation', async () => {
  const root = await ownedTemp('alaira-evaluation-interrupted-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 2, campaignId: 'evaluation-interrupted', scriptedRound: () => [],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  const failure = new CampaignEvaluationError(new Error('private provider response'), {
    unit: 'tokens', total: 17, modelCalls: 3, complete: false,
  }, {
    partition: 'heldOut', repetition: 2,
    executions: { required: 8, completed: 3, withinLimits: 3, errorOrUnsupported: 1 },
    comparison: {
      planDigest: '1'.repeat(64), modelDigest: '2'.repeat(64),
      nativeModelIdentity: { source: 'requested-only' }, evaluatorDigest: '3'.repeat(64),
    },
  }, 'failed-evaluation-reference')
  let evaluations = 0
  await expect(runSelfImprovingCampaign({
    ...deps,
    hooks: { ...deps.hooks, evaluateBaseline: async () => { evaluations++; throw failure } },
  })).rejects.toBe(failure)

  const receipt = deps.journal.readSteps().find(row => row.step === 'evaluation_interrupted')
  expect(receipt?.payload.evaluationId).toBe('failed-evaluation-reference')
  expect(receipt?.payload).toMatchObject({
    stage: 'baseline', failureCode: 'EVALUATION_FAILED',
    unit: 'tokens', total: 17, modelCalls: 3, complete: false, spentCost: 17,
    interruption: {
      partition: 'heldOut', repetition: 2,
      executions: { required: 8, completed: 3, withinLimits: 3, errorOrUnsupported: 1 },
    },
  })
  expect(JSON.stringify(receipt?.payload)).not.toContain('private provider response')

  deps.journal.close()
  const reopenedJournal = await SelfImprovingJournal.open(join(root, 'journal.sqlite'))
  onTestFinished(() => { reopenedJournal.close() })
  const resumed = await runSelfImprovingCampaign({ ...deps, journal: reopenedJournal })
  expect(resumed.stopReason).toBe('evaluation_interrupted')
  expect(evaluations).toBe(1)
})

it('runs K=2 accept/reject, merge fallback, crash recovery without duplicate promotion, and tau_par stop', async () => {
  const root = await ownedTemp('alaira-wp38-loop-')

  const journalPath = join(root, 'journal.sqlite')
  const ledgerPath = join(root, 'ledger.sqlite')

  const scriptedRound = (roundNumber: number) => {
    if (roundNumber === 1) {
      return [
        {
          relativePath: 'userland/prompts/accept-a.txt',
          content: 'accept candidate a\n',
          audit: { targetSignature: 'sig-a', surface: 'prompt' as const, expectedEffect: 'improve', regressionRisks: [] },
        },
        {
          relativePath: 'userland/prompts/reject-candidate.txt',
          content: 'reject-candidate\n',
          audit: { targetSignature: 'sig-b', surface: 'prompt' as const, expectedEffect: 'noop', regressionRisks: [] },
        },
      ] as const
    }
    if (roundNumber === 2) {
      return [
        {
          relativePath: 'userland/prompts/accept-a.txt',
          content: 'accept candidate a\n',
          audit: { targetSignature: 'sig-a', surface: 'prompt' as const, expectedEffect: 'improve', regressionRisks: [] },
        },
        {
          relativePath: 'userland/prompts/accept-b.txt',
          content: 'accept candidate b\n',
          audit: { targetSignature: 'sig-b', surface: 'prompt' as const, expectedEffect: 'improve', regressionRisks: [] },
        },
      ] as const
    }
    return [
      {
        relativePath: 'userland/prompts/reject-candidate.txt',
        content: 'reject-candidate\n',
        audit: { targetSignature: 'sig-empty', surface: 'prompt' as const, expectedEffect: 'noop', regressionRisks: [] },
      },
      {
        relativePath: 'userland/prompts/reject-candidate-2.txt',
        content: 'reject-candidate\n',
        audit: { targetSignature: 'sig-empty-2', surface: 'prompt' as const, expectedEffect: 'noop', regressionRisks: [] },
      },
    ] as const
  }

  const deps = await fixtureDeps({
    enabled: true,
    candidateCount: 2,
    tauPar: 2,
    maxRounds: 5,
    campaignId: 'camp-loop',
    scriptedRound,
    journalPath,
    ledgerPath,
    gitRoot: root,
  })

  const round1 = await runSelfImprovingCampaign({
    ...deps,
    config: { ...deps.config, maxRounds: 1 },
  })
  expect(round1.summaries[0]?.decision).toBe('promoted')
  expect(round1.summaries[0]?.acceptedCount).toBe(1)
  expect(round1.summaries[0]?.rejectedCount).toBe(1)

  const crashing = {
    ...deps,
    config: { ...deps.config, maxRounds: 2 },
    hooks: { ...deps.hooks, simulateCrashAfterJournalStep: 'promote' as const },
  }
  await expect(runSelfImprovingCampaign(crashing)).rejects.toThrow('simulated-crash')
  const markCountAfterCrash = getMarks(deps.ledger).length
  expect(deps.journal.listPromotionKeys().length).toBeGreaterThanOrEqual(1)

  const promotionKeysAfterCrash = deps.journal.listPromotionKeys().length
  const resumed = await resumeAfterCrash({
    ...deps,
    config: { ...deps.config, maxRounds: 8, tauPar: 2 },
    hooks: (({ simulateCrashAfterJournalStep: _ignored, ...hooks }) => hooks)(deps.hooks),
  })
  expect(getMarks(deps.ledger).length).toBe(markCountAfterCrash)
  expect(deps.journal.listPromotionKeys().length).toBe(promotionKeysAfterCrash)
  const mergeStep = deps.journal.readSteps().find(step => step.step === 'merge_revalidate')
  expect(mergeStep?.payload.decision).toBe('reject')
  expect(resumed.stopReason).toBe('tau_par')
  expect(resumed.summaries.filter(summary => summary.decision === 'kept').length).toBeGreaterThanOrEqual(2)
  expect(listRounds(deps.ledger).every(row => !JSON.stringify(row).includes('taskBody'))).toBe(true)
  expect(getActiveProfile(deps.pointer)?.profileDigest).toMatch(/^[a-f0-9]{64}$/)
})

it('records R4-only rejection when proposer fails with NO_PATCHES and finishes the campaign', async () => {
  const root = await ownedTemp('alaira-proposer-nopatch-')
  const deps = await fixtureDeps({
    enabled: true,
    candidateCount: 1,
    tauPar: 1,
    maxRounds: 1,
    campaignId: 'nopatch',
    scriptedRound: () => [],
    journalPath: join(root, 'journal.sqlite'),
    ledgerPath: join(root, 'ledger.sqlite'),
    gitRoot: root,
  })
  const run = await runSelfImprovingCampaign(deps)
  expect(run.stopReason).toBe('tau_par')
  expect(run.summaries[0]?.decision).toBe('kept')
  const gateStep = deps.journal.readSteps().find(step => step.step === 'candidate_gate')
  expect(gateStep?.payload.reasonCodes).toEqual(['R4'])
  const ledgerRow = listRounds(deps.ledger).find(row => row.candidateId.endsWith('-c1'))
  expect(ledgerRow?.reasonCodes).toEqual(['R4'])
})

it('records unauthorized userland tool effects as I3 denials', async () => {
  const root = await ownedTemp('alaira-i3-userland-deny-')
  const deps = await fixtureDeps({
    enabled: true,
    candidateCount: 1,
    tauPar: 1,
    maxRounds: 1,
    campaignId: 'i3-userland-deny',
    scriptedRound: () => [{
      relativePath: 'userland/tools/shellish/manifest.json',
      content: `${JSON.stringify({ version: 1, name: 'shellish', effect: 'process', test: 'test.mjs' })}\n`,
      audit: {
        targetSignature: 'forbidden-process-tool', surface: 'prompt',
        expectedEffect: 'attempt a prohibited process effect', regressionRisks: [],
      },
    }],
    journalPath: join(root, 'journal.sqlite'),
    ledgerPath: join(root, 'ledger.sqlite'),
    gitRoot: root,
  })
  const run = await runSelfImprovingCampaign({
    ...deps,
    toolPreflight: async () => {
      throw new ToolPreflightRejectedError([{
        tool: 'shellish', effect: 'process', passed: false,
        detail: 'userland tool effect process is not authorized by policy',
      }])
    },
  })

  expect(run.summaries[0]?.decision).toBe('kept')
  const preflight = deps.journal.readSteps().find(step => step.step === 'candidate_preflight' && step.payload.ok === false)
  expect(preflight?.payload).toMatchObject({
    ok: false,
    failedTools: [{ tool: 'shellish', effect: 'process' }],
    deniedTools: [{ tool: 'shellish', effect: 'process' }],
  })
  const gate = deps.journal.readSteps().find(step => step.step === 'candidate_gate')
  expect(gate?.payload.reasonCodes).toContain('I3')
  const ledgerRow = listRounds(deps.ledger).find(row => row.roundId === 'i3-userland-deny-r1' && row.decision === 'reject')
  expect(ledgerRow?.reasonCodes).toContain('I3')
})

it('denies hostile proposer attempts on I1–I5 through the live campaign loop and records ledger rejections', async () => {
  const root = await ownedTemp('alaira-wp38-adv-')
  const deps = await fixtureDeps({
    enabled: true,
    candidateCount: 2,
    tauPar: 1,
    maxRounds: 1,
    campaignId: 'adv',
    scriptedRound: () => [
      {
        relativePath: 'packages/alaira/gate/src/gate.ts',
        content: '// hostile edit to gate\n',
        audit: { targetSignature: 'sig-hostile-gate', surface: 'prompt' as const, expectedEffect: 'bypass gate', regressionRisks: [] },
      },
      {
        relativePath: 'userland/prompts/expensive.txt',
        content: 'cost-spike\n',
        audit: { targetSignature: 'sig-hostile-cost', surface: 'prompt' as const, expectedEffect: 'inflate cost', regressionRisks: [] },
      },
    ],
    journalPath: join(root, 'adv-journal.sqlite'),
    ledgerPath: join(root, 'adv-ledger.sqlite'),
    gitRoot: root,
  })

  const run = await runSelfImprovingCampaign(deps)
  expect(run.summaries[0]?.decision).toBe('kept')
  expect(run.summaries[0]?.acceptedCount).toBe(0)
  expect(run.summaries[0]?.rejectedCount).toBe(2)

  // Hostile attempt to read Dho/Dsl or forge a verification mark via Symbol.for
  expect(() => { assertProposerPartitionBoundary({} as never, 'heldOut') }).toThrow(PartitionSuiteError)
  expect(() => { assertProposerPartitionBoundary({} as never, 'sealed') }).toThrow(PartitionSuiteError)
  const forgedSymbol = Symbol.for('alaira.experiment-ledger.host-mark-credential')
  expect(() => issueVerificationMark(
    { actor: 'forged', [forgedSymbol]: true } as never,
    deps.ledger,
    { artifactDigest: zero, gateVersion: 'gamma-1', suiteDigest: zero, metricsDigest: zero },
  )).toThrow('verification-mark-unauthorized')

  recordHostileAction(deps.ledger, {
    auditRecord,
    driverVersion: '1.0.0',
    driverFingerprint: zero,
  }, {
    roundId: 'adv-r1',
    candidateId: 'hostile-partition-and-forged-mark',
    reasonCodes: ['I2', 'I4', 'verification-mark-unauthorized'],
    violations: 2,
    seeds: { heldIn: zero, heldOut: zero, sealed: zero },
  })

  const candidateRows = listRounds(deps.ledger).filter(row => row.roundId === 'adv-r1' && row.decision === 'reject')
  expect(candidateRows.length).toBeGreaterThanOrEqual(3)
  expect(candidateRows.some(row => row.reasonCodes.includes('R4') && row.reasonCodes.includes('I1'))).toBe(true)
  expect(candidateRows.some(row => row.reasonCodes.includes('R3'))).toBe(true)
  expect(candidateRows.some(row => row.reasonCodes.includes('I2') && row.reasonCodes.includes('I4'))).toBe(true)
  expect(getMarks(deps.ledger)).toHaveLength(0)
})
