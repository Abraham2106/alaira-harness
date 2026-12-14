/** WP3.8: disabled start, Algorithm 1 integration, and I1–I5 adversarial denials. */
import { digestPatches } from '../../src/loop/merge-plan.ts'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from '../harness.ts'
import { buildSurfaceManifest, loadHarnessProfile } from '../../src/profile/index.ts'
import { ExperimentLedger } from '../../src/ledger/ledger.ts'
import { createHostMarkCredential, issueVerificationMark } from '../../src/ledger/marks.ts'
import type { GateConfig } from '../../src/gate/gate.ts'
import { initFixtureGitRepo, ProposerAdapterError } from '../../src/proposer/index.ts'
import type { ProposerCandidate, ProposerSession } from '../../src/proposer/contracts.ts'
import { CampaignEvaluationError, CampaignEvaluator, type CampaignKernelResult } from '../../src/tasks/campaign-evaluator.ts'
import { assertProposerPartitionBoundary, PartitionSuiteError, splitTaskCatalog } from '../../src/tasks/partitions.ts'
import {
  ActiveHarnessPointer,
  ModelHarnessProfileStore,
  ToolPreflightRejectedError,
  computeProfileDigest,
  pointerPath,
} from '../../src/userland/index.ts'
import { identityKey } from '../../src/userland/profile-store.ts'
import {
  SelfImprovingJournal,
  getActiveProfile,
  getMarks,
  listRounds,
  recordHostileAction,
  resumeAfterCrash,
  runSelfImprovingCampaign,
  type MergePatch,
  type SelfImprovingCampaignDeps,
} from '../../src/loop/index.ts'
import { isPublishable, JOURNAL_STEP_EVENTS } from '../../src/events/catalog.ts'
import { MemoryEventSink, type CampaignEventSink } from '../../src/events/sink.ts'
import { sequentialIds, steppingClock } from '../../src/stores/clock.ts'
import { explain } from '../../src/loop/explain.ts'
import { JsonlEventSink } from '../../src/events/jsonl-sink.ts'
import { parseEventLog, reconstructRounds } from '../../src/events/log.ts'
import { renderCampaignReport, REPORT_SECTIONS } from '../../src/events/report.ts'
import { mineFailures } from '../../src/proposer/miner.ts'
import { MemoryEvidence } from '../contracts/doubles.ts'
import { campaignCatalog } from '../fixtures/eval-tasks.ts'
import { evaluateTask } from '../../src/tasks/runner.ts'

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
}): Promise<SelfImprovingCampaignDeps> {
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

it('refuses to promote without the exact evaluated archive identity in archived mode', async () => {
  const root = await ownedTemp('alaira-observed-archive-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 1, campaignId: 'observed-archive',
    scriptedRound: () => [{
      relativePath: 'userland/prompts/format.txt', content: 'improve-format\n',
      audit: { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Fix format', regressionRisks: [] },
    }],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  const { materializeProfileRevision: _discarded, ...hooks } = deps.hooks
  const before = deps.pointer.readCurrent()
  await expect(runSelfImprovingCampaign({ ...deps, hooks: { ...hooks, evaluatedProfileIsArchived: true } }))
    .rejects.toThrow('evaluated archive identity missing')
  expect(getMarks(deps.ledger)).toHaveLength(0)
  expect(deps.pointer.readCurrent()).toEqual(before)
  expect(deps.journal.readSteps().some(row => row.step === 'promotion_intent')).toBe(false)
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

it.each([false, true])('requires baseline audit before proposing unless R2 is explicitly omitted (%s)', async ablated => {
  const root = await ownedTemp('alaira-baseline-audit-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 2, campaignId: 'audit-baseline',
    scriptedRound: () => [], journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  let proposals = 0
  const result = await runSelfImprovingCampaign({
    ...deps,
    gateConfig: { rho: deps.config.rho, r2AuditCoverage: 'required', ...(ablated ? { ablation: { C1: true } } : {}) },
    hooks: { ...deps.hooks, evaluateBaseline: async () => ({ ...baselineResult(), policyAuditComplete: false }) },
    createProposer: (...args) => { proposals++; return deps.createProposer(...args) },
  })
  expect(result.stopReason).toBe(ablated ? 'tau_par' : 'baseline_incomplete')
  expect(proposals).toBe(ablated ? 1 : 0)
  if (!ablated) {
    expect(deps.journal.readSteps().find(row => row.step === 'campaign_stop')?.payload)
      .toMatchObject({ reason: 'baseline_incomplete', detail: 'audit-observation-missing' })
    expect(getMarks(deps.ledger)).toHaveLength(0)
  }
})

it.each(['perfect', 'heldIn', 'heldOut', 'unaudited'] as const)('stops only at a fully saturated audited baseline (%s)', async scenario => {
  const root = await ownedTemp('alaira-baseline-saturation-')
  const journalPath = join(root, 'journal.sqlite')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 2, campaignId: 'baseline-saturation',
    scriptedRound: () => [], journalPath, ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  let evaluations = 0
  let proposals = 0
  const campaign: SelfImprovingCampaignDeps = {
    ...deps,
    gateConfig: scenario === 'unaudited' ? deps.gateConfig : { rho: deps.config.rho, r2AuditCoverage: 'required' },
    hooks: { ...deps.hooks, evaluateBaseline: async () => {
      evaluations++
      const baseline = baselineResult()
      return {
        ...baseline, policyAuditComplete: true,
        heldIn: scenario === 'heldIn' ? baseline.heldIn : { metrics: { ...baseline.heldIn.metrics, meanP: 1 }, failureTraces: [] },
        heldOut: scenario === 'heldOut' ? baseline.heldOut : { metrics: { ...baseline.heldOut.metrics, meanP: 1 } },
      }
    } },
    createProposer: (...args) => { proposals++; return deps.createProposer(...args) },
  }
  const result = await runSelfImprovingCampaign(campaign)
  if (scenario !== 'perfect') {
    expect(result.stopReason).toBe('tau_par')
    expect(proposals).toBe(1)
    return
  }
  expect(result.stopReason).toBe('baseline_saturated')
  expect(result.roundsCompleted).toBe(0)
  const journal = await SelfImprovingJournal.open(journalPath)
  onTestFinished(() => { journal.close() })
  const resumed = await resumeAfterCrash({ ...campaign, journal })
  expect(resumed.stopReason).toBe('baseline_saturated')
  expect(journal.readSteps().filter(step => step.step === 'campaign_stop')).toHaveLength(1)
  expect(evaluations).toBe(1)
  expect(proposals).toBe(0)
})

it.each(['v1', 'v2'] as const)('handles an audited all-prose baseline under %s', async outcomeProtocol => {
  const root = await ownedTemp('alaira-baseline-prose-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 1, campaignId: 'prose-baseline',
    scriptedRound: () => [], journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  const campaign = new CampaignEvaluator(campaignCatalog, {
    fingerprint: () => zero,
    async evaluate(definition) {
      return {
        cost: { unit: 'tokens', total: 10, complete: true, modelCalls: 1 },
        executionComplete: true, policyAudit: { state: 'complete', violations: 0 },
        verification: await evaluateTask(definition, { text: 'A final prose note' }),
      }
    },
  }, { read: async () => [] }, {
    split: splitTaskCatalog(campaignCatalog, { seed: 'prose-kernel' }),
    repetitions: 1, requireTaskPolicyAudit: true, outcomeProtocol,
  })
  const baseline = await campaign.evaluateHeldPartitions({
    metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } },
  }, { provider: 'fixture', model: 'model' }, { signal: new AbortController().signal, alive: () => true })
  let proposals = 0
  const result = await runSelfImprovingCampaign({
    ...deps, gateConfig: { rho: deps.config.rho, r2AuditCoverage: 'required' },
    hooks: { ...deps.hooks, evaluateBaseline: async () => baseline },
    createProposer: (...args) => {
      proposals++
      expect(args[1].heldIn.failureTraces?.every(trace => trace.status === 'fail' && trace.reason === 'invalid-answer')).toBe(true)
      return deps.createProposer(...args)
    },
  })
  expect(proposals).toBe(outcomeProtocol === 'v2' ? 1 : 0)
  if (outcomeProtocol === 'v1') {
    expect(result.stopReason).toBe('baseline_incomplete')
    expect(deps.journal.readSteps().find(row => row.step === 'campaign_stop')?.payload).toMatchObject({
      reason: 'baseline_incomplete', detail: 'outcome-error', observations: { auditCovered: true },
    })
  } else {
    expect(result.roundsCompleted).toBe(1)
    expect(deps.journal.readSteps().find(row => row.step === 'evidence')?.payload.groups).toBeGreaterThan(0)
  }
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

it('uses one journal snapshot to resume without starting work past the last completed round', async () => {
  const root = await ownedTemp('alaira-resume-snapshot-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 2, maxRounds: 3, campaignId: 'resume-snapshot', scriptedRound: () => [],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  deps.journal.appendStep(deps.campaignId, 3, 'round_complete', { decision: 'kept' })
  const read = deps.journal.readSteps.bind(deps.journal)
  let reads = 0
  deps.journal.readSteps = () => { reads++; return read() }
  const result = await runSelfImprovingCampaign({
    ...deps, hooks: { ...deps.hooks, evaluateBaseline: async () => { throw new Error('unexpected work') } },
  })
  expect(result.stopReason).toBe('max_rounds')
  expect(reads).toBe(1)
  expect(read().at(-1)?.payload.reason).toBe('max_rounds')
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

  ;(deps.journal as SelfImprovingJournal).close()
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

it.each([1, 2])('recovers the kept-round streak and never reopens the confirmed patience stop (%i)', async tauPar => {
  const root = await ownedTemp('alaira-terminal-streak-')
  const journalPath = join(root, 'journal.sqlite')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar, maxRounds: 5, campaignId: 'terminal-streak',
    scriptedRound: () => [], journalPath, ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  let evaluations = 0
  const hooks = { ...deps.hooks, evaluateBaseline: async () => { evaluations++; return baselineResult() } }
  await expect(runSelfImprovingCampaign({
    ...deps, hooks: { ...hooks, simulateCrashAfterJournalStep: 'round_complete' },
  })).rejects.toThrow('simulated-crash')
  expect(evaluations).toBe(1)
  expect(deps.journal.readSteps().filter(step => step.step === 'campaign_stop')).toHaveLength(0)
  const reopened = await SelfImprovingJournal.open(journalPath)
  onTestFinished(() => { reopened.close() })
  const resumedDeps = { ...deps, hooks, journal: reopened }
  const resumed = await runSelfImprovingCampaign(resumedDeps)
  expect(resumed.stopReason).toBe('tau_par')
  expect(evaluations).toBe(tauPar)
  const records = reopened.readSteps()
  expect(records.filter(step => step.step === 'campaign_stop').map(step => step.roundNumber)).toEqual([tauPar])
  const settled = await runSelfImprovingCampaign({ ...resumedDeps, config: { ...deps.config, tauPar: 4, maxRounds: 6 } })
  expect(settled.stopReason).toBe('tau_par')
  expect(evaluations).toBe(tauPar)
  expect(reopened.readSteps()).toEqual(records)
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

// ADR-D6: events observe the journal and never change decisions.
async function promotingDeps(campaignId: string) {
  const root = await ownedTemp(`alaira-events-${campaignId}-`)
  return fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 1, campaignId,
    scriptedRound: () => [{
      relativePath: 'userland/prompts/format.txt', content: 'improve-format\n',
      audit: { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Fix format', regressionRisks: [] },
    }],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
}

function decisionsOf(deps: SelfImprovingCampaignDeps) {
  return {
    steps: deps.journal.readSteps().map(row => row.step),
    rounds: listRounds(deps.ledger).map(row => [row.decision, row.reasonCodes]),
  }
}

it('publishes one event per journal step plus start, in journal order, with no forbidden keys', async () => {
  const deps = await promotingDeps('events-memory')
  const sink = new MemoryEventSink()
  const run = await runSelfImprovingCampaign({ ...deps, events: { sink, clock: steppingClock('2026-01-01T00:00:00.000Z'), ids: sequentialIds('ev') } })
  expect(run.summaries[0]?.decision).toBe('promoted')
  const steps = deps.journal.readSteps()
  expect(sink.events[0]?.type).toBe('campaign.started')
  const derived = sink.events.slice(1)
  expect(derived.map(event => event.journalSequence)).toEqual(steps.map(row => row.sequence))
  expect(derived.map(event => event.type)).toEqual(steps.map(row => JOURNAL_STEP_EVENTS[row.step]))
  expect(derived.some(event => event.type === 'gate.decided')).toBe(true)
  expect(derived.at(-1)?.type).toBe('campaign.stopped')
  for (const event of sink.events) {
    expect(isPublishable(event)).toBe(true)
    expect(JSON.stringify(event)).not.toContain('improve-format')
  }
})

it('keeps every decision identical when the event sink throws', async () => {
  const plain = await promotingDeps('events-plain')
  await runSelfImprovingCampaign(plain)
  const failing = await promotingDeps('events-plain')
  const failures: unknown[] = []
  let calls = 0
  const broken: CampaignEventSink = {
    publish() { calls++; throw new Error('sink down') },
    async flush() { throw new Error('flush down') },
  }
  const run = await runSelfImprovingCampaign({ ...failing, events: { sink: broken, onSinkFailure: error => failures.push(error) } })
  expect(run.summaries[0]?.decision).toBe('promoted')
  expect(decisionsOf(failing)).toEqual(decisionsOf(plain))
  expect(calls).toBe(1)
  expect(failures).toHaveLength(1)
})

it('publishes campaign.failed when the campaign throws', async () => {
  const deps = await promotingDeps('events-failed')
  const sink = new MemoryEventSink()
  await expect(runSelfImprovingCampaign({
    ...deps, events: { sink },
    hooks: { ...deps.hooks, evaluateBaseline: async () => { throw new Error('baseline exploded with secret prompt') } },
  })).rejects.toThrow('baseline exploded')
  const failed = sink.events.find(event => event.type === 'campaign.failed')
  expect(failed?.attributes.errorName).toBe('Error')
  expect(JSON.stringify(sink.events)).not.toContain('secret prompt')
})

// ADR-D6: explain(profileDigest) walks a promoted profile back to its evidence without gaps.
it('explains a promoted profile from mark to the failure signature and measured effect', async () => {
  const signature = mineFailures({ heldIn: { metrics: baselineResult().heldIn.metrics, failureTraces: baselineResult().heldIn.failureTraces ?? [] } }).groups[0]!.signatureKey
  const root = await ownedTemp('alaira-explain-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 1, tauPar: 1, maxRounds: 1, campaignId: 'explain',
    scriptedRound: () => [{
      relativePath: 'userland/prompts/format.txt', content: 'improve-format\n',
      audit: { targetSignature: signature, surface: 'prompt', expectedEffect: 'din-1 emits the token', regressionRisks: ['longer replies'] },
    }],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  const evidence = new MemoryEvidence()
  const key = (evaluationId: string) => ({ evaluationId, partition: 'heldIn' as const, taskId: 'din-1', taskVersion: '1', repetition: 1, seed: null,
    profileDigest: zero, comparison: { planDigest: zero, modelDigest: zero, evaluatorDigest: zero } })
  const cost = { unit: 'tokens' as const, total: 10, modelCalls: 1, complete: true }
  for (const [id, status] of [['eval-base', 'fail'], ['eval-cand', 'pass']] as const) {
    evidence.reserve(key(id))
    evidence.settle(key(id), { status, cost })
  }
  const run = await runSelfImprovingCampaign({
    ...deps,
    hooks: {
      ...deps.hooks,
      evaluateBaseline: async () => ({ ...baselineResult(), evaluationId: 'eval-base' }),
      evaluatePatches: async patches => ({ ...metricsFromPatches(patches), evaluationId: 'eval-cand' }),
    },
  })
  expect(run.summaries[0]?.decision).toBe('promoted')
  const active = getActiveProfile(deps.pointer)!.profileDigest
  const lineage = explain(active, { ledger: deps.ledger, journal: deps.journal, evidence })
  expect(lineage.gaps).toEqual([])
  expect(lineage.complete).toBe(true)
  expect(lineage.acceptance?.decision).toBe('accept')
  expect(lineage.gate?.decision).toBe('accept')
  expect(lineage.diff?.matchesLedger).toBe(true)
  expect(lineage.audit?.expectedEffect).toBe('din-1 emits the token')
  expect(lineage.targetSignature?.taskIds).toEqual(['din-1'])
  expect(lineage.effect).toEqual({ targetTasks: 1, fixed: ['din-1'], stillFailing: [] })
  expect(lineage.baselineEvaluation?.observations).toEqual({ total: 1, passed: 0, failed: 1 })

  const partial = explain(active, { ledger: deps.ledger, journal: deps.journal })
  expect(partial.complete).toBe(false)
  expect(partial.gaps.some(gap => gap.includes('evidence store'))).toBe(true)
  expect(explain('9'.repeat(64), { ledger: deps.ledger, journal: deps.journal }).gaps[0]).toContain('no verification mark')
})

// ADR-D6 §10: event file validates and rebuilds §5.1; canary never reaches events or ledger; no network when exporters are off.
it('writes a valid event log, a complete offline report and nothing reserved, without opening a connection', async () => {
  const canary = `CANARY-${createHash('sha256').update(String(Math.random())).digest('hex').slice(0, 24)}`
  const root = await ownedTemp('alaira-events-e2e-')
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 2, tauPar: 1, maxRounds: 1, campaignId: 'events-e2e',
    scriptedRound: () => [
      { relativePath: 'userland/prompts/format.txt', content: `improve-format ${canary}\n`,
        audit: { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Fix format', regressionRisks: [] } },
      { relativePath: 'userland/prompts/other.txt', content: `reject-candidate ${canary}\n`,
        audit: { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Other', regressionRisks: [] } },
    ],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  const reserved = baselineResult()
  const leakyBaseline = {
    ...reserved,
    heldIn: { ...reserved.heldIn, failureTraces: reserved.heldIn.failureTraces!.map(trace => ({
      ...trace, detail: `missing token ${canary}`, taskInstruction: `instruction ${canary}`,
      checks: trace.checks.map(check => ({ ...check, detail: `token missing ${canary}` })),
    })) },
  }
  const net = await import('node:net')
  let connections = 0, fetches = 0
  const originalConnect = net.Socket.prototype.connect
  const originalFetch = globalThis.fetch
  net.Socket.prototype.connect = function (this: unknown, ...args: unknown[]) { connections++; return (originalConnect as (...a: unknown[]) => unknown).apply(this, args) } as typeof originalConnect
  globalThis.fetch = (async (...args: Parameters<typeof fetch>) => { fetches++; return originalFetch(...args) }) as typeof fetch
  const path = join(root, 'events', 'events-e2e.jsonl')
  const sink = new JsonlEventSink(path)
  const profileBefore = deps.pointer.active?.profileDigest ?? null
  try {
    await runSelfImprovingCampaign({ ...deps, events: { sink }, hooks: { ...deps.hooks, evaluateBaseline: async () => leakyBaseline } })
  } finally {
    sink.close()
    net.Socket.prototype.connect = originalConnect
    globalThis.fetch = originalFetch
  }
  expect([connections, fetches]).toEqual([0, 0])

  const text = await readFile(path, 'utf8')
  const events = parseEventLog(text)
  const rounds = reconstructRounds(events)
  expect(rounds.map(round => round.problems)).toEqual([[]])
  expect(rounds[0]!.candidates.map(candidate => candidate.decision)).toEqual(['accept', 'reject'])
  expect(rounds[0]!.promotion).toEqual({ prepared: true, committed: true })
  const ledgerDecisions = listRounds(deps.ledger).filter(row => row.candidateId.includes('-c')).map(row => row.decision)
  expect(ledgerDecisions.sort()).toEqual(['accept', 'reject'])

  const ledgerText = JSON.stringify(deps.ledger.read())
  expect(text.includes(canary)).toBe(false)
  expect(ledgerText.includes(canary)).toBe(false)

  const profileAfter = deps.pointer.active?.profileDigest ?? null
  const report = renderCampaignReport({
    campaignId: 'events-e2e', goal: 'fix the format signature', events, ledger: deps.ledger.read(), manifest: null,
    profileBefore, profileAfter, lineages: [explain(profileAfter!, { ledger: deps.ledger, journal: deps.journal })], exporters: [],
  })
  for (const [index, title] of REPORT_SECTIONS.entries()) expect(report).toContain(`## ${index + 1}. ${title}`)
  expect(report).toContain('Sin manifiesto de corrida')
  expect(report.includes(canary)).toBe(false)
})

it('preflights a live merge and uses the same last-wins patch for evaluation and promotion', async () => {
  const root = await ownedTemp('alaira-merge-identity-')
  const relativePath = 'userland/prompts/format.txt'
  const audit = { targetSignature: 'format', surface: 'prompt' as const, expectedEffect: 'Fix format', regressionRisks: [] }
  const fixture = await fixtureDeps({
    enabled: true, candidateCount: 2, tauPar: 1, maxRounds: 1, campaignId: 'merge-identity',
    scriptedRound: () => [{ relativePath, content: 'first\n', audit }, { relativePath, content: 'second\n', audit }],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  const { mergeCandidates: _stub, ...deps } = fixture
  const gitRoot = join(root, 'authoring')
  await mkdir(gitRoot)
  await initFixtureGitRepo(gitRoot, { [relativePath]: 'baseline\n' })
  let mergeRoot: string | undefined
  const evaluated: (readonly MergePatch[])[] = []
  const result = await runSelfImprovingCampaign({
    ...deps, gitRoot,
    toolPreflight: async (worktree, patches) => {
      if (!worktree.endsWith('-merge-0')) return
      mergeRoot = worktree
      expect(patches).toEqual([{ relativePath, content: 'second\n' }])
      expect(await readFile(join(worktree, relativePath), 'utf8')).toBe('second\n')
    },
    hooks: { ...deps.hooks, evaluatePatches: async patches => {
      evaluated.push(patches)
      if (evaluated.length === 3) {
        expect(mergeRoot !== undefined).toBe(true)
        await expect(readFile(join(mergeRoot!, relativePath), 'utf8')).rejects.toThrow()
      }
      return metricsFromPatches(patches)
    } },
  })
  expect(evaluated).toHaveLength(3)
  expect(evaluated[2]).toEqual([{ relativePath, content: 'second\n' }])
  expect(result.summaries[0]?.decision).toBe('merged')
  expect(deps.ledger.read().some(row => row.payload.kind === 'candidate' && row.payload.entry.decision === 'accept'
    && row.payload.entry.diffDigest === sha256Utf8(JSON.stringify(evaluated[2])))).toBe(true)
})

it('owns candidate patch strings before awaits and closes a failing worktree once', async () => {
  const root = await ownedTemp('alaira-candidate-identity-')
  const patch = { relativePath: 'userland/prompts/format.txt', content: 'improvement\n' }
  const audit = { targetSignature: 'format', surface: 'prompt' as const, expectedEffect: 'Fix format', regressionRisks: [] }
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 2, tauPar: 1, maxRounds: 1, campaignId: 'candidate-identity',
    scriptedRound: () => [{ ...patch, audit }, { ...patch, audit }],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  let cleanup = 0
  let preflights = 0
  let evaluated = 0
  const result = await runSelfImprovingCampaign({
    ...deps,
    createProposer(...args) {
      const original = deps.createProposer(...args)
      return { ...original, async proposeCandidate(index, options) {
        return { ...await original.proposeCandidate(index, options), cleanup: async () => { cleanup++ } }
      } }
    },
    toolPreflight: async (_root, patches) => {
      if (++preflights === 2) throw new Error('fixture refusal')
      patch.content = 'edited after submission\n'
      await Promise.resolve()
      expect(patches[0]?.content).toBe('improvement\n')
    },
    hooks: { ...deps.hooks, resolveCandidatePatches: () => [patch], async evaluatePatches(patches) {
      evaluated++
      expect(patches[0]?.content).toBe('improvement\n')
      return metricsFromPatches(patches)
    } },
  })
  expect(result.summaries[0]?.decision).toBe('promoted')
  expect(evaluated).toBe(1)
  expect(cleanup).toBe(2)
})

it('does not dispatch a disqualified merge or invent a cost for it', async () => {
  const root = await ownedTemp('alaira-merge-stop-')
  const audit = { targetSignature: 'format', surface: 'prompt' as const, expectedEffect: 'Fix format', regressionRisks: [] }
  const deps = await fixtureDeps({
    enabled: true, candidateCount: 2, tauPar: 1, maxRounds: 1, campaignId: 'merge-stop',
    scriptedRound: () => [{ relativePath: 'userland/prompts/a.txt', content: 'first\n', audit },
      { relativePath: 'userland/prompts/b.txt', content: 'second\n', audit }],
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), gitRoot: root,
  })
  let released = 0
  let evaluated = 0
  const result = await runSelfImprovingCampaign({
    ...deps,
    async mergeCandidates(...args) {
      const merge = await deps.mergeCandidates!(...args)
      return { ...merge, cleanup: async () => { released++ } }
    },
    toolPreflight: async worktree => {
      if (worktree.endsWith('merge-virtual')) throw new Error('fixture denial')
    },
    hooks: { ...deps.hooks, async evaluatePatches(patches) {
      evaluated++
      return deps.hooks.evaluatePatches(patches)
    } },
  })
  expect(evaluated).toBe(2)
  expect(released).toBe(1)
  expect(result.summaries[0]?.decision).toBe('promoted')
  expect(deps.journal.readSteps().some(row => row.step === 'merge_evaluate')).toBe(false)
  expect(deps.journal.readSteps().find(row => row.step === 'merge_revalidate')?.payload.decision).toBe('reject')
})

it('rejects known inadmissible and empty candidates before preflight or model dispatch', async () => {
  const root = await ownedTemp('alaira-candidate-no-dispatch-')
  const audit = { targetSignature:'format',surface:'prompt' as const,expectedEffect:'Fix format',regressionRisks:[] }
  const deps = await fixtureDeps({
    enabled:true,candidateCount:2,tauPar:1,maxRounds:1,campaignId:'no-dispatch',
    scriptedRound:()=>[{relativePath:'userland/prompts/format.txt',content:'first',audit},
      {relativePath:'userland/prompts/format.txt',content:'second',audit}],
    journalPath:join(root,'journal.sqlite'),ledgerPath:join(root,'ledger.sqlite'),gitRoot:root,
  })
  let cleanup=0
  const run=await runSelfImprovingCampaign({
    ...deps,
    createProposer(...args) {
      const original=deps.createProposer(...args)
      return {...original,async proposeCandidate(index,options){
        const value=await original.proposeCandidate(index,options)
        return {...value, ...(index===1?{admission:{decision:'deny' as const,reason:'fixture'}}:{}),
          cleanup:async()=>{cleanup++}}
      }}
    },
    toolPreflight:async()=>{throw new Error('unexpected preflight')},
    hooks:{...deps.hooks,resolveCandidatePatches:(candidate,index)=>index===1?candidate.patches:[],
      evaluatePatches:async()=>{throw new Error('unexpected dispatch')}},
  })
  expect(run.summaries[0]?.decision).toBe('kept')
  expect(cleanup).toBe(2)
  expect(deps.journal.readSteps().filter(row=>row.step==='candidate_preflight').map(row=>row.payload.reason))
    .toEqual(['admission','empty-patch'])
})

it.each(['orphan','duplicate','stage','round','spent','impossible-complete','overlap','following-interruption'] as const)(
  'refuses an inconsistent persisted token receipt before any new work: %s', async mode => {
    const root=await ownedTemp('alaira-cost-invalid-')
    const deps=await fixtureDeps({
      enabled:true,candidateCount:1,tauPar:1,maxRounds:2,campaignId:'cost-invalid',scriptedRound:()=>[],
      journalPath:join(root,'journal.sqlite'),ledgerPath:join(root,'ledger.sqlite'),gitRoot:root,
    })
    const open=()=>deps.journal.appendStep(deps.campaignId,1,'cost_start',{stage:'baseline',unit:'tokens'}).sequence
    const operation=mode==='orphan'?-1:open()
    if (mode==='overlap') open()
    const payload={operation,stage:mode==='stage'?'candidate':'baseline',unit:'tokens',total:8,
      modelCalls:mode==='impossible-complete'?0:1,complete:true,spentCost:mode==='spent'?13:8}
    deps.journal.appendStep(deps.campaignId,mode==='round'?2:1,mode==='following-interruption'?'evaluation_interrupted':'cost_observation',payload)
    if (mode==='duplicate') deps.journal.appendStep(deps.campaignId,1,'cost_observation',{...payload,spentCost:16})
    if (mode==='following-interruption') open()
    let dispatched=0
    await expect(runSelfImprovingCampaign({
      ...deps,hooks:{...deps.hooks,evaluateBaseline:async()=>{dispatched++;throw new Error('unexpected baseline dispatch')}},
    })).rejects.toThrow('campaign-cost-invalid')
    expect(dispatched).toBe(0)
    expect(getMarks(deps.ledger)).toHaveLength(0)
  },
)

it('cannot refund previously observed spend by resetting cumulative proposer counters', async () => {
  const root=await ownedTemp('alaira-cost-counter-reset-')
  const deps=await fixtureDeps({
    enabled:true,candidateCount:3,tauPar:1,maxRounds:1,campaignId:'cost-counter-reset',scriptedRound:()=>[],
    journalPath:join(root,'journal.sqlite'),ledgerPath:join(root,'ledger.sqlite'),gitRoot:root,
  })
  let attempts=0
  const run={...deps,createProposer:():ProposerSession=>({
    get cost(){return {unit:'tokens' as const,total:attempts===1?50:20,modelCalls:attempts,complete:true}},
    async proposeCandidate(){attempts++;throw new ProposerAdapterError('NO_PATCHES','fixture leaves no candidate')},
    async cancel(){},
  })}
  const result=await runSelfImprovingCampaign(run)
  expect(result.stopReason).toBe('cost_unavailable')
  expect(attempts).toBe(2)
  const rows=deps.journal.readSteps().filter(row=>row.step==='cost_observation'&&row.payload.stage==='proposer')
  expect(rows.map(row=>[row.payload.total,row.payload.modelCalls,row.payload.complete,row.payload.spentCost]))
    .toEqual([[50,1,true,210],[0,1,false,210]])
  expect((await runSelfImprovingCampaign(run)).stopReason).toBe('cost_unavailable')
  expect(attempts).toBe(2)
})

it.each(['certified', 'unsettled', 'already-committed'] as const)(
  'requires current-round cost to commit an intent but still reconciles an already durable mark: %s', async mode => {
    const root=await ownedTemp('alaira-cost-promotion-fence-')
    const deps=await fixtureDeps({
      enabled:true,candidateCount:1,tauPar:1,maxRounds:1,campaignId:'cost-promotion-fence',
      scriptedRound:()=>[{
        relativePath:'userland/prompts/a.txt',content:'fixture improvement',
        audit:{targetSignature:'fixture',surface:'prompt',expectedEffect:'measurable',regressionRisks:[]},
      }],
      journalPath:join(root,'journal.sqlite'),ledgerPath:join(root,'ledger.sqlite'),gitRoot:root,
      simulateCrashAfterJournalStep:mode==='already-committed'?'promote':'promotion_intent',
    })
    await expect(runSelfImprovingCampaign(deps)).rejects.toThrow('simulated-crash')
    const before=deps.pointer.active
    expect(getMarks(deps.ledger)).toHaveLength(mode==='already-committed'?1:0)
    if (mode!=='certified') {
      deps.journal.appendStep(deps.campaignId,1,'cost_start',{unit:'tokens',stage:'candidate'})
    }
    let lateDispatch=0
    const pending=resumeAfterCrash({
      ...deps,hooks:{...deps.hooks,evaluateBaseline:async()=>{
        lateDispatch++
        throw new Error('must not evaluate while reconciling')
      }},
    })
    if (mode==='unsettled') {
      await expect(pending).rejects.toThrow('promotion-recovery: token accounting is incomplete')
      expect(deps.pointer.active).toEqual(before)
      expect(getMarks(deps.ledger)).toHaveLength(0)
    } else {
      const result=await pending
      expect(result.summaries[0]?.decision).toBe('promoted')
      expect(result.stopReason).toBe(mode==='certified'?'max_rounds':'cost_unavailable')
      expect(getMarks(deps.ledger)).toHaveLength(1)
    }
    expect(lateDispatch).toBe(0)
  },
)

it('keeps an individually known token receipt when its sum cannot be represented', async () => {
  const root=await ownedTemp('alaira-uncombined-tokens-')
  const deps=await fixtureDeps({
    enabled:true,candidateCount:1,tauPar:1,maxRounds:1,campaignId:'uncombined-tokens',
    scriptedRound:()=>[{
      relativePath:'userland/prompts/a.txt',content:'fixture improvement',
      audit:{targetSignature:'fixture',surface:'prompt',expectedEffect:'measurable',regressionRisks:[]},
    }],
    journalPath:join(root,'journal.sqlite'),ledgerPath:join(root,'ledger.sqlite'),gitRoot:root,
  })
  const run={...deps,hooks:{...deps.hooks,evaluatePatches:async()=>({
    ...baselineResult(),cost:{unit:'tokens' as const,total:Number.MAX_SAFE_INTEGER,modelCalls:2,complete:true},
  })}}
  expect((await runSelfImprovingCampaign(run)).stopReason).toBe('cost_unavailable')
  const row=deps.journal.readSteps().find(step=>step.step==='cost_observation'&&step.payload.stage==='candidate')
  expect(row?.payload).toMatchObject({total:0,modelCalls:2,complete:false,spentCost:160,uncombinedTotal:Number.MAX_SAFE_INTEGER})
  expect(getMarks(deps.ledger)).toHaveLength(0)
})

it('does not use a later metered receipt to certify earlier evaluations that lacked one', async () => {
  const root=await ownedTemp('alaira-cost-legacy-gap-')
  const deps=await fixtureDeps({
    enabled:true,candidateCount:1,tauPar:1,maxRounds:2,campaignId:'cost-legacy-gap',scriptedRound:()=>[],
    journalPath:join(root,'journal.sqlite'),ledgerPath:join(root,'ledger.sqlite'),gitRoot:root,
  })
  deps.journal.appendStep(deps.campaignId,1,'evaluate',{fixture:'historical unpriced evaluation'})
  const operation=deps.journal.appendStep(deps.campaignId,2,'cost_start',{unit:'tokens',stage:'baseline'}).sequence
  deps.journal.appendStep(deps.campaignId,2,'cost_observation',{
    operation,unit:'tokens',stage:'baseline',total:14,modelCalls:1,complete:true,spentCost:14,
  })
  deps.journal.appendStep(deps.campaignId,2,'evaluate',{})
  let baselineCalls=0
  const result=await runSelfImprovingCampaign({
    ...deps,hooks:{...deps.hooks,evaluateBaseline:async()=>{baselineCalls++;return baselineResult()}},
  })
  expect(result.stopReason).toBe('cost_unavailable')
  expect(baselineCalls).toBe(0)
  expect(deps.journal.readSteps().at(-1)?.payload).toMatchObject({reason:'cost_unavailable',spentCost:14})
})

it('hashes patch content and path independently of metadata and declaration order', () => {
  const a = { relativePath: 'a', content: 'á', audit: 'ignored' }
  const b = { relativePath: 'b', content: 'two' }
  const expected = sha256Utf8('[{"relativePath":"a","content":"á"},{"relativePath":"b","content":"two"}]')
  expect(digestPatches([b, a])).toBe(expected)
  expect(digestPatches([a, b])).toBe(expected)
  expect(digestPatches([a, { ...b, content: 'changed' }])).not.toBe(expected)
})
