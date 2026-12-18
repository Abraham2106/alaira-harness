/** Evaluation-only campaigns: the baseline is measured and journaled, then the campaign stops before any proposer. */
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from '../harness.ts'
import { buildSurfaceManifest, loadHarnessProfile } from '../../src/profile/index.ts'
import { ExperimentLedger } from '../../src/ledger/ledger.ts'
import { createHostMarkCredential } from '../../src/ledger/marks.ts'
import { ProposerAdapterError } from '../../src/proposer/index.ts'
import type { ProposerSession } from '../../src/proposer/contracts.ts'
import type { CampaignKernelResult } from '../../src/tasks/campaign-evaluator.ts'
import { ActiveHarnessPointer, ModelHarnessProfileStore, computeProfileDigest, pointerPath } from '../../src/userland/index.ts'
import { identityKey } from '../../src/userland/profile-store.ts'
import { FileRoundStateStore } from '../../src/loop/round-state.ts'
import type { JournalStore } from '../../src/stores/journal-store.ts'
import { SelfImprovingJournal, runSelfImprovingCampaign, type SelfImprovingCampaignDeps } from '../../src/loop/index.ts'

const zero = '0'.repeat(64)
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')

function baselineResult(): CampaignKernelResult {
  return Object.freeze({
    cost: { unit: 'tokens', total: 160, complete: true, modelCalls: 4 },
    comparison: { planDigest: zero, modelDigest: zero, nativeModelIdentity: { source: 'requested-only' }, evaluatorDigest: zero },
    executions: { required: 4, completed: 4, withinLimits: 4, errorOrUnsupported: 0 },
    driverVersion: '1.0.0', driverFingerprint: zero, seeds: { heldIn: zero, heldOut: zero, sealed: zero },
    heldIn: {
      metrics: { meanP: 0.5, cost: 40, violations: 0 },
      failureTraces: [{ taskId: 'din-1', taskVersion: '1', repetition: 1, status: 'fail', detail: 'missing token',
        checks: [{ id: 'verifier:token', status: 'fail', detail: 'token missing' }] }],
    },
    heldOut: { metrics: { meanP: 0.5, cost: 40, violations: 0 } },
    totalViolations: 0,
  } satisfies CampaignKernelResult)
}

// A worse candidate: the gate rejects it, so the round keeps the profile and no mark is issued.
function worse(): CampaignKernelResult {
  const result: CampaignKernelResult = {
    ...baselineResult(), cost: { unit: 'tokens', total: 150, complete: true, modelCalls: 4 },
    heldIn: { metrics: { meanP: 0.4, cost: 41, violations: 0 }, failureTraces: [] },
    heldOut: { metrics: { meanP: 0.45, cost: 41, violations: 0 } },
  }
  return Object.freeze(result)
}

const patch = { relativePath: 'userland/prompts/format.txt', content: 'reject-candidate\n' }

async function fixture(root: string, config: Partial<SelfImprovingCampaignDeps['config']> = {}) {
  const manifest = buildSurfaceManifest(loadHarnessProfile({
    version: 1, id: 'evaluation-only', surfaces: ['userland/prompts'],
    fixed: { prompts: [], tools: [], guards: [] }, budget: { maxFilesChanged: 8, maxDiffBytes: 16_384, maxFileBytes: 8192 },
  }))
  const ledger = await ExperimentLedger.open(join(root, 'ledger.sqlite'), 256)
  onTestFinished(() => { ledger.close() })
  const journal = await SelfImprovingJournal.open(join(root, 'journal.sqlite'))
  onTestFinished(() => { journal.close() })
  const promptRel = 'userland/prompts/base.txt'
  await mkdir(join(root, 'userland', 'prompts'), { recursive: true })
  await writeFile(join(root, 'userland', 'prompts', 'base.txt'), 'baseline prompt\n', 'utf8')
  const store = await ModelHarnessProfileStore.open(join(root, 'profiles'), root)
  const identity = { driverId: 'driver-eval-only', modelId: 'model-eval-only' } as const
  const body = { version: 1 as const, identity, revision: 1, artifacts: [{ path: promptRel, digest: sha256('baseline prompt\n') }], context: {} }
  const profile = await store.register({ ...body, digest: computeProfileDigest(body) })
  const pointer = await ActiveHarnessPointer.open(pointerPath(join(root, 'profiles'), identityKey(identity)), store)
  await pointer.activate(profile.digest)
  const counts = { baselines: 0, candidates: 0, proposers: 0 }
  const proposer = (): ProposerSession => ({
    cost: { unit: 'tokens', total: 0, complete: true, modelCalls: 0 },
    async proposeCandidate(index: number) {
      if (index !== 1) throw new ProposerAdapterError('NO_PATCHES', 'one scripted patch')
      return Object.freeze({
        candidateIndex: index, worktreePath: join(root, 'virtual'),
        delta: [{ relativePath: patch.relativePath, diffBytes: patch.content.length }], patches: [patch],
        audit: { targetSignature: 'format', surface: 'prompt' as const, expectedEffect: 'Fix format', regressionRisks: [] },
        admission: Object.freeze({ decision: 'allow' as const, reason: 'stub', changedFiles: [{ relativePath: patch.relativePath, diffBytes: patch.content.length }] }),
      })
    },
    async cancel() {},
  })
  const deps: SelfImprovingCampaignDeps = {
    config: { enabled: true, maxRounds: 1, tauPar: 1, candidateCount: 1, rho: 0.1, ...config },
    manifest, gitRoot: root, campaignId: 'eval-only', ledger, pointer, profileStore: store,
    markCredential: createHostMarkCredential('kernel-host-eval-only'), journal, gateConfig: { rho: 0.1 },
    roundState: new FileRoundStateStore(join(root, 'round-state')),
    createProposer: () => { counts.proposers++; return proposer() },
    hooks: {
      evaluateBaseline: async () => { counts.baselines++; return baselineResult() },
      evaluatePatches: async () => { counts.candidates++; return worse() },
      resolveCandidatePatches: () => [patch],
      auditRecord: { runId: 'run-eval-only', driverId: 'driver-eval-only', origin: 'evaluation', phase: 'completed', at: '1970-01-01T00:00:00.000Z',
        native: { engine: 'scripted', version: '1.0.0', modelDigest: zero } },
      suiteDigest: zero, profileDigest: profile.digest,
      materializeProfileRevision: async () => { throw new Error('a rejected candidate is never materialized') },
      driverVersion: '1.0.0', driverFingerprint: zero,
    },
  }
  return { deps, counts, profileDigest: profile.digest }
}

async function ownedTemp(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'alaira-eval-only-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  return root
}

/** Journal rows without the time and the chain digest that covers it, the only fields that differ between identical runs. */
const rows = (journal: JournalStore) => journal.readSteps().map(({ at: _at, payload: { digest: _digest, ...payload }, ...row }) => ({ ...row, payload }))
const steps = (journal: JournalStore) => journal.readSteps().map(row => row.step)

it('a campaign without evaluationOnly journals byte for byte what it journaled before the option existed', async () => {
  const { deps, counts } = await fixture(await ownedTemp())
  expect('evaluationOnly' in deps.config).toBe(false)
  const result = await runSelfImprovingCampaign(deps)
  expect(result).toMatchObject({ stopReason: 'tau_par', roundsCompleted: 1 })
  expect(counts).toEqual({ baselines: 1, candidates: 1, proposers: 1 })
  expect(steps(deps.journal)).toEqual([
    'round_start', 'cost_start', 'cost_observation', 'evaluate', 'evidence', 'propose', 'cost_start', 'cost_observation',
    'candidate_preflight', 'cost_start', 'cost_observation', 'candidate_evaluate', 'candidate_gate', 'keep_profile',
    'round_complete', 'campaign_stop',
  ])
  // Recorded from this fixture with the code before run.evaluationOnly existed. A deliberate change to the journal
  // format updates it; the evaluation-only option alone must not.
  expect(sha256(JSON.stringify(rows(deps.journal)))).toBe('f3b93c93ab90f2d61962184f740c676e0b0aea49dfb944aa9e6c7fd75b19ce6b')
})

it('evaluationOnly measures the baseline once, journals it and stops before any proposer or ledger write', async () => {
  const { deps, counts, profileDigest } = await fixture(await ownedTemp(), { evaluationOnly: true })
  const ledgerBefore = deps.ledger.read()
  const result = await runSelfImprovingCampaign(deps)
  expect(result).toEqual({ campaignId: 'eval-only', roundsCompleted: 0, stopReason: 'evaluation_only', summaries: [] })
  expect(counts).toEqual({ baselines: 1, candidates: 0, proposers: 0 })
  expect(steps(deps.journal)).toEqual(['round_start', 'cost_start', 'cost_observation', 'evaluate', 'campaign_stop'])
  const evaluate = deps.journal.readSteps().find(row => row.step === 'evaluate')
  expect(evaluate?.payload.metrics).toEqual({ heldIn: baselineResult().heldIn.metrics, heldOut: baselineResult().heldOut.metrics })
  expect(deps.journal.readSteps().at(-1)?.payload).toMatchObject({ reason: 'evaluation_only' })
  expect(deps.ledger.read()).toEqual(ledgerBefore)
  expect(deps.pointer.readCurrent()?.profileDigest).toBe(profileDigest)
})

it('rerunning a finished evaluation-only campaign neither evaluates again nor writes to the journal', async () => {
  const root = await ownedTemp()
  const { deps, counts } = await fixture(root, { evaluationOnly: true })
  await runSelfImprovingCampaign(deps)
  const before = deps.journal.readSteps()
  const again = await runSelfImprovingCampaign({
    ...deps, hooks: { ...deps.hooks, evaluateBaseline: async () => { throw new Error('must not evaluate again') } },
  })
  expect(again).toEqual({ campaignId: 'eval-only', roundsCompleted: 0, stopReason: 'evaluation_only', summaries: [] })
  expect(deps.journal.readSteps()).toEqual(before)
  expect(counts).toEqual({ baselines: 1, candidates: 0, proposers: 0 })
})

it('a process killed after the journaled baseline resumes from round state and stops without measuring again', async () => {
  const { deps, counts } = await fixture(await ownedTemp(), { evaluationOnly: true })
  const journal = deps.journal
  // Dies exactly where the stop would be journaled, after the baseline and its round state are durable.
  const dying: JournalStore = {
    appendStep: (campaignId, roundNumber, step, payload) => {
      if (step === 'campaign_stop') throw new Error('killed')
      return journal.appendStep(campaignId, roundNumber, step, payload)
    },
    readSteps: () => journal.readSteps(),
    resumeState: campaignId => journal.resumeState(campaignId),
    promotionKey: (campaignId, roundNumber, kind, digest) => journal.promotionKey(campaignId, roundNumber, kind, digest),
    hasPromotion: key => journal.hasPromotion(key),
    commitPromotion: (key, roundNumber) => journal.commitPromotion(key, roundNumber),
    listPromotionKeys: () => journal.listPromotionKeys(),
    lastRoundNumber: campaignId => journal.lastRoundNumber(campaignId),
  }
  await expect(runSelfImprovingCampaign({ ...deps, journal: dying })).rejects.toThrow('killed')
  expect(steps(journal)).toEqual(['round_start', 'cost_start', 'cost_observation', 'evaluate'])
  const resumed = await runSelfImprovingCampaign(deps)
  expect(resumed.stopReason).toBe('evaluation_only')
  expect(counts).toEqual({ baselines: 1, candidates: 0, proposers: 0 })
  expect(steps(journal)).toEqual(['round_start', 'cost_start', 'cost_observation', 'evaluate', 'campaign_stop'])
})

it('an incomplete baseline still stops as baseline_incomplete, and a saturated one ends as evaluation_only', async () => {
  const incomplete = await fixture(await ownedTemp(), { evaluationOnly: true })
  const stopped = await runSelfImprovingCampaign({ ...incomplete.deps, hooks: { ...incomplete.deps.hooks, evaluateBaseline: async () => ({
    ...baselineResult(), executions: { required: 4, completed: 3, withinLimits: 3, errorOrUnsupported: 1 },
  }) } })
  expect(stopped.stopReason).toBe('baseline_incomplete')

  const saturated = await fixture(await ownedTemp(), { evaluationOnly: true })
  const ceiling = await runSelfImprovingCampaign({
    ...saturated.deps, gateConfig: { rho: 0.1, r2AuditCoverage: 'required' },
    hooks: { ...saturated.deps.hooks, evaluateBaseline: async () => ({
      ...baselineResult(), policyAuditComplete: true,
      heldIn: { metrics: { meanP: 1, cost: 40, violations: 0 } }, heldOut: { metrics: { meanP: 1, cost: 40, violations: 0 } },
    }) },
  })
  expect(ceiling.stopReason).toBe('evaluation_only')
  expect(saturated.counts.proposers).toBe(0)
})

it('a cost budget reached by the baseline still wins over evaluationOnly', async () => {
  const { deps, counts } = await fixture(await ownedTemp(), { evaluationOnly: true, costBudget: 100 })
  const result = await runSelfImprovingCampaign(deps)
  expect(result.stopReason).toBe('cost_budget')
  expect(counts).toEqual({ baselines: 1, candidates: 0, proposers: 0 })
})
