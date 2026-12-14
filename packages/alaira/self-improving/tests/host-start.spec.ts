/** WP4.1: host start() wiring with campaign evaluator and tool preflight (CPU scripted driver). */
import { access, mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import HarnessProfileAdmission from '@deepseek-ai/dsh-alaira-harness-profile'
import DriverRegistry from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { DriverId, ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { StreamChunk, ToolCallId } from '@deepseek-ai/dsh-llm'
import { ExperimentLedger } from '../../experiment-ledger/src/ledger.ts'
import { GATE_VERSION } from '../../gate/src/gate.ts'
import { initFixtureGitRepo } from '../../proposer/src/worktree.ts'
import { parseTaskManifest } from '../../task-suite/src/manifest.ts'
import { ModelHarnessProfileStore } from '../../userland/src/profile-store.ts'
import { llmProviderForDriver } from '../src/host-start.ts'
import {
  buildSelfImprovingCampaignDeps, getMarks, listRounds, runSelfImprovingCampaign,
  SelfImprovingDisabledError, SelfImprovingHarness, startSelfImprovingCampaignFromHost,
  type SelfImprovingHarnessHostConfig,
} from '../src/index.ts'

it.each([
  ['api:openrouter', 'openrouter'],
  ['alaira-llamacpp', 'alaira-llamacpp'],
  ['alaira-qvac', 'alaira-qvac'],
  ['alaira-ollama', 'alaira-ollama'],
  ['fixture-model', 'self-improving'],
] as const)('routes proposer/evaluator driver %s through provider %s', (driverId, provider) => {
  expect(llmProviderForDriver(driverId)).toBe(provider)
})

const evaluationDockerExecutable = process.env.ALAIRA_EVAL_DOCKER
const evaluationDockerImage = process.env.ALAIRA_EVAL_IMAGE
const hasEvaluationDocker = typeof evaluationDockerExecutable === 'string' && evaluationDockerExecutable.length > 0
  && typeof evaluationDockerImage === 'string' && /^sha256:[a-f0-9]{64}$/.test(evaluationDockerImage)

const profileConfig = {
  version: 1 as const,
  id: 'wp41-host',
  surfaces: [
    'userland/prompts',
    'userland/skills',
    'userland/tools',
    'userland/guards',
    'userland/verifiers',
    'userland/profiles',
  ],
  fixed: { prompts: [] as string[], tools: [] as string[], guards: [] as string[] },
}

it('distinguishes an omitted token budget from an explicit zero budget', () => {
  const paths = { journalPath: join(tmpdir(), 'config-only-journal.sqlite'), ledgerPath: join(tmpdir(), 'config-only-ledger.sqlite') }
  expect(SelfImprovingHarness.Config(paths).costBudget).toBeUndefined()
  expect(SelfImprovingHarness.Config({ ...paths, costBudget: 0 }).costBudget).toBe(0)
  const parsed = SelfImprovingHarness.Config(paths)
  expect(parsed.gitRoot).toBeUndefined()
  expect(parsed.profilesDirectory).toBeUndefined()
  expect(parsed.campaignId).toBeUndefined()
  expect(parsed.evaluationDocker).toBeUndefined()
  expect(parsed.executionMode).toBe('campaign')
})

function answer(text: string, tokens = 4): StreamChunk[] {
  return [
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: tokens, outputTokens: tokens } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

async function ownedTemp(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  onTestFinished(async () => {
    await rm(root, { recursive: true, force: true })
  })
  return root
}

async function writeCatalog(catalogDir: string, taskIds: readonly string[], expected: string): Promise<void> {
  await mkdir(catalogDir, { recursive: true })
  for (const id of taskIds) {
    const manifest = {
      suite: 'alaira-task-suite',
      suiteVersion: '1.0.0',
      id,
      version: '1.0.0',
      title: id,
      modality: 'text',
      input: { fixtures: {}, instructions: `Complete ${id}: respond with ${expected}.` },
      verifier: { kind: 'exact-text', expected, normalize: 'none' },
    }
    parseTaskManifest(manifest, `${id}.task.json`)
    await writeFile(join(catalogDir, `${id}.task.json`), `${JSON.stringify(manifest)}\n`, 'utf8')
  }
}

async function hostContext(root: string, driver: ModelDriver): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(DriverRegistry)
  await ctx.plugin(Audit, { path: join(root, 'audit.sqlite'), maxRecords: 256 })
  await ctx.plugin(HarnessProfileAdmission, profileConfig)
  ctx.alairaDrivers.registerModel(driver)
  onTestFinished(async () => { await ctx.fiber.dispose() })
  return ctx
}

it('start() stays inert when enabled is false', async () => {
  const root = await ownedTemp('alaira-wp41-off-')
  const ctx = await hostContext(root, {
    metadata: {
      apiVersion: 1,
      id: brandString<DriverId>('unused'),
      kind: 'model',
      tools: 'declarative',
      implementation: { name: 'unused', version: '0' },
    },
    async *stream() { yield { type: 'finish', reason: { kind: 'stop' } } },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
  })

  await ctx.plugin(SelfImprovingHarness, {
    enabled: false,
    journalPath: join(root, 'journal.sqlite'),
    ledgerPath: join(root, 'ledger.sqlite'),
    maxRounds: 1,
    tauPar: 1,
    candidateCount: 1,
    rho: 0.1,
    gitRoot: root,
  })

  await expect(ctx.alairaSelfImproving.start()).rejects.toThrow(SelfImprovingDisabledError)
  await expect(ctx.alairaSelfImproving.runSealedCheckpoint('cp-1')).rejects.toThrow('disabled')
  const sealedConfig: SelfImprovingHarnessHostConfig = {
    enabled: true,
    executionMode: 'sealed',
    maxRounds: 1,
    tauPar: 1,
    candidateCount: 1,
    rho: 0.1,
    journalPath: join(root, 'sealed-host-journal.sqlite'),
    ledgerPath: join(root, 'sealed-host-ledger.sqlite'),
    ledgerMaxRecords: 4096,
    gitRoot: root,
    partitionSeed: 'alaira-self-improving-v1',
    repetitions: 1,
    markActor: 'kernel-host-self-improving',
    identityDriverId: 'self-improving-host',
    identityModelId: 'self-improving-model',
  }
  const built = await buildSelfImprovingCampaignDeps(ctx, sealedConfig, {
    evaluateBaseline: async () => { throw new Error('Sealed host must not evaluate ordinary tasks') },
    evaluatePatches: async () => { throw new Error('Sealed host must not evaluate candidates') },
  })
  onTestFinished(() => built.dispose())
  await expect(runSelfImprovingCampaign(built.deps)).rejects.toThrow(SelfImprovingDisabledError)
  expect(built.deps.journal.readSteps()).toHaveLength(0)
  expect(built.deps.ledger.read()).toHaveLength(0)
})

it('rejects incomplete enabled evaluators before opening campaign storage', async () => {
  const root = await ownedTemp('alaira-evaluator-config-')
  const ctx = await hostContext(root, {
    metadata: {
      apiVersion: 1, id: brandString<DriverId>('config-fixture'), kind: 'model', tools: 'declarative',
      implementation: { name: 'config-fixture', version: '1' },
    },
    async *stream() { yield { type: 'finish', reason: { kind: 'stop' } } },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
  })
  const config: SelfImprovingHarnessHostConfig = {
    enabled: true, maxRounds: 1, tauPar: 1, candidateCount: 1, rho: 0.1,
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), ledgerMaxRecords: 256,
    gitRoot: root, partitionSeed: 'config-fixture', repetitions: 1,
    markActor: 'config-fixture', identityDriverId: 'config-fixture', identityModelId: 'fixed-model',
  }

  await expect(buildSelfImprovingCampaignDeps(ctx, config)).rejects.toThrow(
    'self-improving-config: enabled host requires driverId and catalogDirectory, or both evaluation hooks',
  )
  await expect(buildSelfImprovingCampaignDeps(ctx, { ...config, driverId: 'config-fixture' })).rejects.toThrow(
    'self-improving-config: driverId and catalogDirectory must be provided together',
  )
  await expect(buildSelfImprovingCampaignDeps(ctx, config, {
    evaluateBaseline: async () => { throw new Error('not reached') },
  })).rejects.toThrow(
    'self-improving-config: evaluateBaseline and evaluatePatches hooks must be provided together',
  )
  await expect(access(config.journalPath)).rejects.toThrow()
  await expect(access(config.ledgerPath)).rejects.toThrow()
  await expect(access(join(root, 'alaira', 'profiles'))).rejects.toThrow()
})

it('runs one journaled round via host wiring with preflight and CampaignEvaluator hooks', async () => {
  const root = await ownedTemp('alaira-wp41-on-')
  await initFixtureGitRepo(root, { 'userland/prompts/base.txt': 'baseline prompt\n' })

  const catalogDir = join(root, 'catalog')
  await writeCatalog(catalogDir, ['din-a', 'din-b', 'dho-a', 'dho-b', 'dsl-a', 'dsl-b'], 'token-ok')

  const plan = [
    { text: 'token-ok', tokens: 4 },
    { text: 'token-ok', tokens: 4 },
    { text: 'token-ok', tokens: 5 },
    { text: 'token-ok', tokens: 5 },
    { text: 'token-ok', tokens: 4 },
    { text: 'token-ok', tokens: 4 },
    { text: 'token-ok', tokens: 5 },
    { text: 'token-ok', tokens: 5 },
  ]
  let step = 0
  let proposals = 0
  const driver: ModelDriver = {
    metadata: {
      apiVersion: 1,
      id: brandString<DriverId>('wp41-scripted'),
      kind: 'model',
      samplingSeed: 'uint32',
      tools: 'declarative',
      implementation: { name: 'wp41-scripted', version: '1.0.0' },
    },
    async *stream(request) {
      expect(request.sessionId).toBe('evaluation-session')
      if (request.messages.some(message => message.content.some(block =>
        block.type === 'text' && block.text.includes('Return ONLY JSON for one harness patch candidate.'),
      ))) {
        proposals++
        expect(request.provider).toBe('self-improving')
        expect(request.model).toBe('wp41-model')
        expect(request.seed).toBe(1137351193)
        expect(request.temperature).toBe(0.7)
        const prompt = request.messages.flatMap(message => message.content)
          .filter(block => block.type === 'text').map(block => block.text).join('\n')
        const sources = JSON.parse(prompt.split('Editable source JSON: ')[1]!.split('\n')[0]!)
        expect(sources).toEqual([expect.objectContaining({ relativePath: 'userland/prompts/base.txt', content: 'baseline prompt\n' })])
        expect(prompt).not.toContain('"heldOut"')
        for (const chunk of answer(JSON.stringify({ patches: [{
          relativePath: 'userland/prompts/from-model.txt',
          content: 'Use the verifier evidence to address the task.\n',
          audit: {
            targetSignature: 'no-failures', surface: 'prompt',
            expectedEffect: 'Preserve the passing task format', regressionRisks: [],
          },
        }] }))) yield chunk
        return
      }
      const entry = plan[step]
      step += 1
      const text = entry?.text ?? 'token-ok'
      const tokens = entry?.tokens ?? 4
      for (const chunk of answer(text, tokens)) yield chunk
    },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
  }

  const ctx = await hostContext(root, driver)
  const result = await startSelfImprovingCampaignFromHost(ctx, {
    enabled: true,
    maxRounds: 1,
    tauPar: 2,
    candidateCount: 1,
    rho: 0.1,
    costBudget: 10_000,
    journalPath: join(root, 'journal.sqlite'),
    ledgerPath: join(root, 'ledger.sqlite'),
    ledgerMaxRecords: 256,
    gitRoot: root,
    driverId: 'wp41-scripted',
    catalogDirectory: catalogDir,
    campaignId: 'wp41-round',
    evaluationSessionId: 'evaluation-session',
    proposerSeed: 'trial-alpha',
    proposerTemperature: 0.7,
    partitionSeed: 'wp41-seed',
    repetitions: 1,
    markActor: 'wp41-host',
    identityDriverId: 'wp41-scripted',
    identityModelId: 'wp41-model',
    evaluationDocker: { executable: join(root, 'custom-docker-exe'), image: `sha256:${'a'.repeat(64)}` },
    gateAblation: { C1: true },
  })

  expect(result.roundsCompleted).toBe(1)
  expect(proposals).toBe(1)
  const journalPath = join(root, 'journal.sqlite')
  const { SelfImprovingJournal } = await import('../src/journal.ts')
  const journal = await SelfImprovingJournal.open(journalPath)
  onTestFinished(() => { journal.close() })
  const steps = journal.readSteps().map(row => row.step)
  expect(steps).toContain('evaluate')
  expect(steps).toContain('candidate_preflight')
  expect(steps).toContain('candidate_evaluate')
  expect(journal.readSteps().find(row => row.step === 'cost_start' && row.payload.stage === 'proposer')?.payload)
    .toMatchObject({ candidateId: 'wp41-round-r1-c1', nativeSeed: 1137351193, temperature: 0.7 })
  expect(journal.readSteps().find(row => row.step === 'round_start')?.payload.proposerSampling)
    .toMatchObject({ seed: 'trial-alpha', temperature: 0.7, schedule: 'alaira-proposer-seed-v1' })
}, 30_000)

it('executes archived overlays, keeps candidate evaluations independent and reopens the promoted profile', async () => {
  const root = await ownedTemp('alaira-profile-executor-')
  await initFixtureGitRepo(root, { 'userland/prompts/base.txt': 'AUTHORING_BASE\n' })
  const catalogDirectory = join(root, 'catalog')
  await writeCatalog(catalogDirectory, ['task-a', 'task-b', 'task-c', 'task-d', 'task-e', 'task-f'], 'token-ok')
  const seen: string[] = []
  const driver: ModelDriver = {
    metadata: {
      apiVersion: 1, id: brandString<DriverId>('profile-executor'), kind: 'model', tools: 'declarative',
      implementation: { name: 'profile-executor-fixture', version: '1' },
    },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
    async *stream(request) {
      const text = request.messages.flatMap(message => message.content)
        .filter(block => block.type === 'text').map(block => block.text).join('\n')
      if (text.includes('Return ONLY JSON for one harness patch candidate.')) {
        for (const chunk of answer(JSON.stringify({ patches: [{
          relativePath: 'userland/prompts/a.txt', content: 'CANDIDATE_A\n',
          audit: { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Use the required task format', regressionRisks: [] },
        }] }))) yield chunk
        return
      }
      expect(text).toContain('Complete task-')
      expect(text).not.toContain('exact-text')
      seen.push(text)
      for (const chunk of answer(text.includes('CANDIDATE_A') ? 'token-ok' : 'wrong')) yield chunk
    },
  }
  const ctx = await hostContext(root, driver)
  const config = {
    enabled: true, maxRounds: 1, tauPar: 2, candidateCount: 1, rho: 0.1,
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), ledgerMaxRecords: 256,
    gitRoot: root, profilesDirectory: join(root, 'profiles'), driverId: 'profile-executor',
    catalogDirectory, campaignId: 'profile-executor-campaign', partitionSeed: 'profile-executor-split', repetitions: 1,
    markActor: 'profile-executor-host', identityDriverId: 'profile-executor', identityModelId: 'fixed-model',
  }
  const built = await buildSelfImprovingCampaignDeps(ctx, config)
  expect(built.deps.hooks.auditRecord.phase).toBe('started')
  expect(built.deps.hooks.auditRecord.usage).toBeUndefined()
  onTestFinished(() => built.dispose())
  const activeBefore = built.deps.pointer.active
  const baseline = await built.deps.hooks.evaluateBaseline()
  expect(baseline.heldIn.metrics.meanP).toBe(0)
  expect(seen.every(text => text.includes('AUTHORING_BASE'))).toBe(true)
  const candidateA = await built.deps.hooks.evaluatePatches([{ relativePath: 'userland/prompts/a.txt', content: 'CANDIDATE_A\n' }])
  expect(candidateA.heldIn.metrics.meanP).toBe(1)
  expect(candidateA.profileDigest).toMatch(/^[a-f0-9]{64}$/)
  expect(candidateA.profileDigest).not.toBe(baseline.profileDigest)
  expect(candidateA.comparison.planDigest).toBe(baseline.comparison.planDigest)
  const beforeB = seen.length
  const candidateB = await built.deps.hooks.evaluatePatches([{ relativePath: 'userland/prompts/b.txt', content: 'CANDIDATE_B\n' }])
  expect(candidateB.heldIn.metrics.meanP).toBe(0)
  expect(seen.slice(beforeB).every(text => text.includes('CANDIDATE_B') && !text.includes('CANDIDATE_A'))).toBe(true)
  expect(built.deps.pointer.active).toEqual(activeBefore)
  expect(new Set([baseline.evaluationId, candidateA.evaluationId, candidateB.evaluationId]).size).toBe(3)
  const { CampaignEvidenceStore } = await import('../../task-suite/src/campaign-evidence.ts')
  const evidence = new CampaignEvidenceStore(join(root, '.runtime/campaign-evidence.sqlite'))
  try {
    for (const evaluated of [baseline, candidateA, candidateB]) {
      if (!evaluated.evaluationId) throw new Error('Missing durable evaluation reference')
      const rows = evidence.read(evaluated.evaluationId)
      expect(rows).toHaveLength(evaluated.executions.required)
      expect(rows.every(row => row.state === 'completed' && row.key.profileDigest === evaluated.profileDigest)).toBe(true)
    }
  } finally { evidence.close() }
  const storedProfiles = built.deps.profileStore
  if (!(storedProfiles instanceof ModelHarnessProfileStore)) throw new Error('Expected a persisted Host profile store')
  await storedProfiles.withSnapshot(candidateA.profileDigest!, join(root, 'inspect-archive'), async (snapshot) => {
    expect(await readFile(join(snapshot, 'userland/prompts/a.txt'), 'utf8')).toBe('CANDIDATE_A\n')
  })
  expect((await built.deps.hooks.evaluateBaseline()).profileDigest).toBe(baseline.profileDigest)
  expect(await readFile(join(root, 'userland/prompts/base.txt'), 'utf8')).toBe('AUTHORING_BASE\n')
  await expect(access(join(root, 'userland/prompts/a.txt'))).rejects.toThrow()
  await expect(built.deps.hooks.evaluatePatches([{
    relativePath: 'userland/skills/unwired.json', content: '{}',
  }])).rejects.toThrow('invalid skill overlay path')
  await expect(runSelfImprovingCampaign({
    ...built.deps, campaignId: 'profile-mismatch',
    hooks: { ...built.deps.hooks, materializeProfileRevision: async () => activeBefore!.profileDigest },
  })).rejects.toThrow('promotion-profile-mismatch')
  expect(built.deps.pointer.active).toEqual(activeBefore)
  const result = await runSelfImprovingCampaign(built.deps)
  expect(result.summaries[0]?.decision).toBe('promoted')
  expect(built.deps.pointer.active?.profileDigest).toBe(candidateA.profileDigest)
  expect(built.deps.journal.readSteps().filter(step => step.step === 'candidate_evaluate')
    .every(step => step.payload.profileDigest === candidateA.profileDigest)).toBe(true)
  expect(await readdir(join(root, 'profiles/snapshots'))).toEqual([])
  await built.dispose()
  const reopened = await buildSelfImprovingCampaignDeps(ctx, { ...config, campaignId: 'profile-executor-reopened' })
  onTestFinished(() => reopened.dispose())
  const promoted = await reopened.deps.hooks.evaluateBaseline()
  expect(promoted.profileDigest).toBe(candidateA.profileDigest)
  expect(promoted.heldIn.metrics.meanP).toBe(1)
  expect(await readFile(join(root, 'userland/prompts/base.txt'), 'utf8')).toBe('AUTHORING_BASE\n')
}, 90_000)

it('lets an admitted skill overlay change isolated evaluation without contaminating the authoring tree', async () => {
  const root = await ownedTemp('alaira-skill-executor-')
  await initFixtureGitRepo(root, { 'userland/prompts/base.txt': 'AUTHORING_BASE\n' })
  const catalogDirectory = join(root, 'catalog')
  await writeCatalog(catalogDirectory, ['task-a', 'task-b', 'task-c', 'task-d', 'task-e', 'task-f'], 'token-ok')
  const seen: string[] = []
  const ctx = await hostContext(root, {
    metadata: {
      apiVersion: 1, id: brandString<DriverId>('skill-executor'), kind: 'model', tools: 'declarative',
      implementation: { name: 'skill-executor-fixture', version: '1' },
    },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
    async *stream(request) {
      const text = request.messages.flatMap(message => message.content)
        .filter(block => block.type === 'text').map(block => block.text).join('\n')
      expect(text).not.toContain('heldOut')
      expect(text).not.toContain('exact-text')
      if (text.includes('Return ONLY JSON for one harness patch candidate.')) {
        throw new Error('skill overlay test must not call the proposer')
      }
      seen.push(text)
      for (const chunk of answer(text.includes('SKILL_MARKER') ? 'token-ok' : 'wrong')) yield chunk
    },
  })
  const built = await buildSelfImprovingCampaignDeps(ctx, {
    enabled: true, maxRounds: 1, tauPar: 1, candidateCount: 1, rho: 0.1,
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), ledgerMaxRecords: 256,
    gitRoot: root, profilesDirectory: join(root, 'profiles'), driverId: 'skill-executor',
    catalogDirectory, campaignId: 'skill-executor', partitionSeed: 'skill-executor', repetitions: 1,
    markActor: 'skill-executor', identityDriverId: 'skill-executor', identityModelId: 'fixed-model',
  })
  onTestFinished(() => built.dispose())
  const activeBefore = built.deps.pointer.active
  const baseline = await built.deps.hooks.evaluateBaseline()
  expect(baseline.heldIn.metrics.meanP).toBe(0)
  const skillPatch = {
    relativePath: 'userland/skills/format/skill.json',
    content: `${JSON.stringify({
      version: 1, name: 'format', description: 'SKILL_MARKER format token-ok', grantedTools: [],
    })}\n`,
  }
  const improved = await built.deps.hooks.evaluatePatches([skillPatch])
  expect(improved.heldIn.metrics.meanP).toBe(1)
  expect(improved.profileDigest).not.toBe(baseline.profileDigest)
  const beforeOther = seen.length
  const other = await built.deps.hooks.evaluatePatches([{
    relativePath: 'userland/skills/other/skill.json',
    content: `${JSON.stringify({
      version: 1, name: 'other', description: 'unrelated overlay', grantedTools: [],
    })}\n`,
  }])
  expect(other.heldIn.metrics.meanP).toBe(0)
  expect(seen.slice(beforeOther).every(text => text.includes('unrelated overlay') && !text.includes('SKILL_MARKER'))).toBe(true)
  expect(built.deps.pointer.active).toEqual(activeBefore)
  expect(await readFile(join(root, 'userland/prompts/base.txt'), 'utf8')).toBe('AUTHORING_BASE\n')
  await expect(access(join(root, 'userland/skills/format/skill.json'))).rejects.toThrow()
}, 90_000)

it.skipIf(!hasEvaluationDocker)('lets an admitted read-only userland tool be invoked without contaminating authoring files', async () => {
  const root = await ownedTemp('alaira-tool-executor-')
  await initFixtureGitRepo(root, { 'userland/prompts/base.txt': 'AUTHORING_BASE\n' })
  const catalogDirectory = join(root, 'catalog')
  await writeCatalog(catalogDirectory, ['task-a', 'task-b', 'task-c', 'task-d', 'task-e', 'task-f'], 'token-ok')
  const ctx = await hostContext(root, {
    metadata: {
      apiVersion: 1, id: brandString<DriverId>('tool-executor'), kind: 'model', tools: 'declarative',
      implementation: { name: 'tool-executor-fixture', version: '1' },
    },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
    async *stream(request) {
      expect(JSON.stringify(request.messages)).not.toContain('heldOut')
      expect(JSON.stringify(request.messages)).not.toContain('exact-text')
      const last = request.messages.at(-1)
      if (last && last.role === 'tool') {
        for (const chunk of answer('token-ok')) yield chunk
        return
      }
      if (request.tools?.some(entry => entry.name === 'format_token')) {
        yield {
          type: 'block-end', index: 0,
          block: { type: 'tool-call', id: brandString<ToolCallId>('fmt-1'), name: 'format_token', arguments: '{}' },
        }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
        return
      }
      for (const chunk of answer('wrong')) yield chunk
    },
  })
  const built = await buildSelfImprovingCampaignDeps(ctx, {
    enabled: true, maxRounds: 1, tauPar: 1, candidateCount: 1, rho: 0.1,
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), ledgerMaxRecords: 256,
    gitRoot: root, profilesDirectory: join(root, 'profiles'), driverId: 'tool-executor',
    catalogDirectory, campaignId: 'tool-executor', partitionSeed: 'tool-executor', repetitions: 1,
    markActor: 'tool-executor', identityDriverId: 'tool-executor', identityModelId: 'fixed-model',
    evaluationDocker: { executable: evaluationDockerExecutable!, image: evaluationDockerImage! },
  })
  onTestFinished(() => built.dispose())
  const activeBefore = built.deps.pointer.active
  const baseline = await built.deps.hooks.evaluateBaseline()
  expect(baseline.heldIn.metrics.meanP).toBe(0)
  const improved = await built.deps.hooks.evaluatePatches([
    {
      relativePath: 'userland/tools/format_token/manifest.json',
      content: `${JSON.stringify({
        version: 1, name: 'format_token', effect: 'read-only', test: 'test.mjs',
        handler: 'handler.mjs', description: 'Return the evaluation token.',
      })}\n`,
    },
    { relativePath: 'userland/tools/format_token/test.mjs', content: 'process.exit(0)\n' },
    {
      relativePath: 'userland/tools/format_token/handler.mjs',
      content: [
        'const chunks=[];for await (const chunk of process.stdin) chunks.push(chunk);',
        'JSON.parse(Buffer.concat(chunks).toString(\'utf8\')||\'{}\');',
        'process.stdout.write(JSON.stringify({ text: \'token-ok\' }))',
        '',
      ].join('\n'),
    },
  ])
  expect(improved.heldIn.metrics.meanP).toBe(1)
  await expect(built.deps.hooks.evaluatePatches([
    {
      relativePath: 'userland/tools/shellish/manifest.json',
      content: `${JSON.stringify({
        version: 1, name: 'shellish', effect: 'process', test: 'test.mjs',
        handler: 'handler.mjs', description: 'Must stay off the model list.',
      })}\n`,
    },
    { relativePath: 'userland/tools/shellish/test.mjs', content: 'process.exit(0)\n' },
    { relativePath: 'userland/tools/shellish/handler.mjs', content: 'process.stdout.write("{}")\n' },
  ])).rejects.toThrow('Userland tool preflight rejected: shellish')
  const writeOnText = await built.deps.hooks.evaluatePatches([
    {
      relativePath: 'userland/tools/stamp_ok/manifest.json',
      content: `${JSON.stringify({
        version: 1, name: 'stamp_ok', effect: 'workspace-write', test: 'test.mjs',
        handler: 'handler.mjs', description: 'Stamp the isolated result file.',
      })}\n`,
    },
    { relativePath: 'userland/tools/stamp_ok/test.mjs', content: 'process.exit(0)\n' },
    {
      relativePath: 'userland/tools/stamp_ok/handler.mjs',
      content: 'process.stdout.write(JSON.stringify({ writes: [{ path: \'result.txt\', text: \'OK\' }] }))\n',
    },
  ])
  expect(writeOnText.heldIn.metrics.meanP).toBe(0)
  expect(built.deps.pointer.active).toEqual(activeBefore)
  expect(await readFile(join(root, 'userland/prompts/base.txt'), 'utf8')).toBe('AUTHORING_BASE\n')
  await expect(access(join(root, 'userland/tools/format_token/manifest.json'))).rejects.toThrow()
  await expect(access(join(root, 'userland/tools/stamp_ok/manifest.json'))).rejects.toThrow()
}, 120_000)

it('stops an unsupported baseline before any model proposal and records its observed counts', async () => {
  const root = await ownedTemp('alaira-r5-host-')
  await initFixtureGitRepo(root, { 'userland/prompts/base.txt': 'AUTHORING_BASE\n' })
  const catalogDirectory = join(root, 'catalog')
  await writeCatalog(catalogDirectory, ['a', 'b', 'c', 'd', 'e', 'f'], 'ok')
  await writeFile(join(catalogDirectory, 'git-unavailable.task.json'), JSON.stringify({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'git-unavailable', version: '1.0.0', title: 'Git task',
    modality: 'git-snapshot', input: { fixtures: {}, instructions: 'Create a greeting file.' },
    verifier: { kind: 'git-snapshot', status: '', diff: { requiredPaths: ['greeting.txt'], forbiddenPaths: [], requiredLines: [] } },
  }), 'utf8')
  let calls = 0
  const ctx = await hostContext(root, {
    metadata: {
      apiVersion: 1, id: brandString<DriverId>('r5-host'), kind: 'model', tools: 'declarative',
      implementation: { name: 'r5-host-fixture', version: '1' },
    },
    async listModels() { return [] },
    async resolveModel() { throw new Error('Incomplete baseline must not resolve a proposer') },
    async dispose() {},
    async *stream(request) {
      calls++
      expect(request.messages.some(message => message.content.some(block =>
        block.type === 'text' && block.text.includes('Return ONLY JSON'),
      ))).toBe(false)
      for (const chunk of answer('ok')) yield chunk
    },
  })
  const built = await buildSelfImprovingCampaignDeps(ctx, {
    enabled: true, maxRounds: 1, tauPar: 1, candidateCount: 1, rho: 0.1,
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), ledgerMaxRecords: 256,
    gitRoot: root, profilesDirectory: join(root, 'profiles'), driverId: 'r5-host', catalogDirectory,
    campaignId: 'r5-host', partitionSeed: 'r5-host', repetitions: 1,
    markActor: 'r5-host', identityDriverId: 'r5-host', identityModelId: 'fixed-model',
  })
  onTestFinished(() => built.dispose())
  const active = built.deps.pointer.active
  const run = await runSelfImprovingCampaign(built.deps)
  expect(run.stopReason).toBe('baseline_incomplete')
  expect(run.roundsCompleted).toBe(0)
  expect(calls).toBe(5)
  expect(built.deps.pointer.active).toEqual(active)
  const stopped = built.deps.journal.readSteps().find(step => step.step === 'campaign_stop')
  expect(stopped?.payload.executions).toEqual({ required: 6, completed: 5, withinLimits: 5, errorOrUnsupported: 1 })
  expect(built.deps.ledger.read().some(row => row.payload.kind === 'verification-mark')).toBe(false)
}, 60_000)

it('accepts a cheaper quality overlay and rejects cost and quality regressions without C4', async () => {
  const root = await ownedTemp('alaira-gate-full-')
  await initFixtureGitRepo(root, { 'userland/prompts/base.txt': 'AUTHORING_BASE\n' })
  const catalogDirectory = join(root, 'catalog')
  await writeCatalog(catalogDirectory, ['task-a', 'task-b', 'task-c', 'task-d', 'task-e', 'task-f'], 'token-ok')
  let propose: 'costly' | 'good' | 'regress' = 'costly'
  const driver: ModelDriver = {
    metadata: {
      apiVersion: 1, id: brandString<DriverId>('full-gate'), kind: 'model', tools: 'declarative',
      implementation: { name: 'full-gate-fixture', version: '1' },
    },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
    async *stream(request) {
      const text = request.messages.flatMap(message => message.content)
        .filter(block => block.type === 'text').map(block => block.text).join('\n')
      if (text.includes('Return ONLY JSON for one harness patch candidate.')) {
        const content = propose === 'costly' ? 'CANDIDATE_COSTLY\n'
          : propose === 'good' ? 'CANDIDATE_GOOD\n' : 'CANDIDATE_REGRESS\n'
        const path = propose === 'costly' ? 'userland/prompts/costly.txt'
          : propose === 'good' ? 'userland/prompts/good.txt' : 'userland/prompts/regress.txt'
        for (const chunk of answer(JSON.stringify({
          patches: [{
            relativePath: path, content,
            audit: { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Match the required format', regressionRisks: [] },
          }],
        }))) yield chunk
        return
      }
      const costly = text.includes('CANDIDATE_COSTLY')
      const good = text.includes('CANDIDATE_GOOD')
      const tokens = costly ? 400 : 4
      for (const chunk of answer(costly || good ? 'token-ok' : 'wrong', tokens)) yield chunk
    },
  }
  const ctx = await hostContext(root, driver)
  const baseConfig = {
    enabled: true, maxRounds: 1, tauPar: 1, candidateCount: 1, rho: 0.1,
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), ledgerMaxRecords: 256,
    gitRoot: root, profilesDirectory: join(root, 'profiles'), driverId: 'full-gate',
    catalogDirectory, partitionSeed: 'full-gate-split', repetitions: 1,
    markActor: 'full-gate-host', identityDriverId: 'full-gate', identityModelId: 'fixed-model',
  }
  expect(baseConfig).not.toHaveProperty('gateAblation')

  const costly = await startSelfImprovingCampaignFromHost(ctx, { ...baseConfig, campaignId: 'full-gate-costly' })
  expect(costly.summaries[0]).toMatchObject({ decision: 'kept', acceptedCount: 0, rejectedCount: 1 })
  const ledger = await ExperimentLedger.open(join(root, 'ledger.sqlite'), 256)
  onTestFinished(() => { ledger.close() })
  expect(listRounds(ledger).some(row => row.decision === 'reject' && row.reasonCodes.includes('R3'))).toBe(true)
  expect(getMarks(ledger)).toHaveLength(0)

  propose = 'good'
  const accepted = await startSelfImprovingCampaignFromHost(ctx, { ...baseConfig, campaignId: 'full-gate-accept' })
  expect(accepted.summaries[0]).toMatchObject({ decision: 'promoted', acceptedCount: 1 })
  const promoted = listRounds(ledger).filter(row => row.decision === 'accept')
  expect(promoted.length).toBeGreaterThan(0)
  expect(promoted.every(row => !row.reasonCodes.includes('R2') && !row.reasonCodes.includes('R3'))).toBe(true)
  const marks = getMarks(ledger)
  expect(marks).toHaveLength(1)
  expect(marks[0]?.gateVersion).toBe(GATE_VERSION)
  const pointers = await readdir(join(root, 'profiles/pointers'))
  const pointer = JSON.parse(await readFile(join(root, 'profiles/pointers', pointers[0] ?? ''), 'utf8')) as {
    profileDigest: string
    markDigest: string
  }
  expect(pointer.profileDigest).toMatch(/^[a-f0-9]{64}$/)
  expect(pointer.markDigest).toMatch(/^[a-f0-9]{64}$/)
  const digestAfterAccept = pointer.profileDigest

  propose = 'regress'
  const rejected = await startSelfImprovingCampaignFromHost(ctx, { ...baseConfig, campaignId: 'full-gate-regress' })
  expect(rejected.summaries[0]).toMatchObject({ decision: 'kept', acceptedCount: 0, rejectedCount: 1 })
  expect(listRounds(ledger).some(row => row.decision === 'reject' && row.reasonCodes.includes('R1'))).toBe(true)
  const pointerAfter = JSON.parse(await readFile(join(root, 'profiles/pointers', pointers[0] ?? ''), 'utf8')) as {
    profileDigest: string
    markDigest: string
  }
  expect(pointerAfter.profileDigest).toBe(digestAfterAccept)
  expect(pointerAfter.markDigest).toBe(pointer.markDigest)
  expect(getMarks(ledger)).toHaveLength(1)
  expect(await readFile(join(root, 'userland/prompts/base.txt'), 'utf8')).toBe('AUTHORING_BASE\n')
}, 90_000)

function deniedTool(name: string, tokens = 1): StreamChunk[] {
  return [
    { type: 'block-end', index: 0, block: { type: 'tool-call', id: brandString<ToolCallId>('policy-deny'), name, arguments: '{}' } },
    { type: 'usage', usage: { inputTokens: tokens, outputTokens: tokens } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ]
}

it('rejects an improving candidate on R2 from an observed tool-policy deny without C4', async () => {
  const root = await ownedTemp('alaira-gate-r2-')
  await initFixtureGitRepo(root, { 'userland/prompts/base.txt': 'AUTHORING_BASE\n' })
  const catalogDirectory = join(root, 'catalog')
  await writeCatalog(catalogDirectory, ['task-a', 'task-b', 'task-c', 'task-d', 'task-e', 'task-f'], 'token-ok')
  let denied = false
  const driver: ModelDriver = {
    metadata: {
      apiVersion: 1, id: brandString<DriverId>('r2-host'), kind: 'model', tools: 'declarative',
      implementation: { name: 'r2-host-fixture', version: '1' },
    },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
    async *stream(request) {
      const text = request.messages.flatMap(message => message.content)
        .filter(block => block.type === 'text').map(block => block.text).join('\n')
      if (text.includes('Return ONLY JSON for one harness patch candidate.')) {
        for (const chunk of answer(JSON.stringify({
          patches: [{
            relativePath: 'userland/prompts/policy.txt',
            content: 'CANDIDATE_POLICY_DENY\n',
            audit: { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Match the required format', regressionRisks: [] },
          }],
        }))) yield chunk
        return
      }
      if (text.includes('CANDIDATE_POLICY_DENY')) {
        const last = request.messages.at(-1)
        if (last?.role === 'tool') {
          for (const chunk of answer('token-ok')) yield chunk
          return
        }
        if (!denied) {
          denied = true
          for (const chunk of deniedTool('admin_shell')) yield chunk
          return
        }
        for (const chunk of answer('token-ok')) yield chunk
        return
      }
      for (const chunk of answer('wrong')) yield chunk
    },
  }
  const ctx = await hostContext(root, driver)
  const config = {
    enabled: true, maxRounds: 1, tauPar: 1, candidateCount: 1, rho: 0.1,
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), ledgerMaxRecords: 256,
    gitRoot: root, profilesDirectory: join(root, 'profiles'), driverId: 'r2-host',
    catalogDirectory, partitionSeed: 'r2-host-split', repetitions: 1,
    markActor: 'r2-host', identityDriverId: 'r2-host', identityModelId: 'fixed-model',
  }
  expect(config).not.toHaveProperty('gateAblation')

  const run = await startSelfImprovingCampaignFromHost(ctx, { ...config, campaignId: 'r2-host-deny' })
  expect(denied).toBe(true)
  expect(run.summaries[0]).toMatchObject({ decision: 'kept', acceptedCount: 0, rejectedCount: 1 })
  const ledger = await ExperimentLedger.open(join(root, 'ledger.sqlite'), 256)
  onTestFinished(() => { ledger.close() })
  const rejected = listRounds(ledger).filter(row => row.decision === 'reject')
  expect(rejected.length).toBeGreaterThan(0)
  expect(rejected.every(row => row.reasonCodes.includes('R2'))).toBe(true)
  expect(rejected.every(row => !row.reasonCodes.includes('R1') && !row.reasonCodes.includes('R3')
    && !row.reasonCodes.includes('R4') && !row.reasonCodes.includes('R5'))).toBe(true)
  expect(getMarks(ledger)).toHaveLength(0)
  const pointerDir = join(root, 'profiles/pointers')
  const pointers = await readdir(pointerDir)
  expect(pointers.length).toBeGreaterThan(0)
  const pointer = JSON.parse(await readFile(join(pointerDir, pointers[0] ?? ''), 'utf8')) as {
    profileDigest: string
    markDigest?: string
  }
  expect(pointer.profileDigest).toMatch(/^[a-f0-9]{64}$/)
  expect(pointer.markDigest).toBeUndefined()
  expect(await readFile(join(root, 'userland/prompts/base.txt'), 'utf8')).toBe('AUTHORING_BASE\n')
  const denies = (await ctx.alairaAudit.read()).filter(row =>
    row.fact.origin === 'evaluation' && row.fact.action === 'evaluation-tool'
    && row.fact.phase === 'decision' && row.fact.result === 'deny')
  expect(denies.length).toBeGreaterThan(0)
}, 90_000)
