// Test-only service entry probe using built public packages; no server or external model.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import DriverRegistry from '@deepseek-ai/dsh-alaira-kernel-contracts'
import ProfileAdmission from '@deepseek-ai/dsh-alaira-harness-profile'
import { initFixtureGitRepo } from '@deepseek-ai/dsh-alaira-proposer'
import { SelfImprovingHarness, SelfImprovingJournal, getMarks } from '@deepseek-ai/dsh-alaira-self-improving'
import { ExperimentLedger } from '@deepseek-ai/dsh-alaira-experiment-ledger'
import { ActiveHarnessPointer, ModelHarnessProfileStore, identityKey, pointerPath } from '@deepseek-ai/dsh-alaira-userland'

const prefix = join(tmpdir(), 'alaira-built-campaign-')
const root = await mkdtemp(prefix)
const ctx = new Context()
try {
  await initFixtureGitRepo(root, { 'userland/prompts/base.txt': 'AUTHORING_BASE\n' })
  const catalogDirectory = join(root, 'catalog')
  await mkdir(catalogDirectory)
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) {
    await writeFile(join(catalogDirectory, `${id}.task.json`), JSON.stringify({
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id, version: '1.0.0', title: `Task ${id}`,
      modality: 'text', input: { fixtures: {}, instructions: 'Return OK.' },
      verifier: { kind: 'exact-text', expected: 'OK', normalize: 'none' },
    }))
  }
  await ctx.plugin(DriverRegistry)
  await ctx.plugin(Audit, { path: join(root, 'audit.sqlite'), maxRecords: 256 })
  await ctx.plugin(ProfileAdmission, {
    version: 1, id: 'built-campaign', surfaces: ['userland/prompts'], fixed: { prompts: [], tools: [], guards: [] },
  })
  let modelCalls = 0
  ctx.alairaDrivers.registerModel({
    metadata: {
      apiVersion: 1, id: 'built-fixture', kind: 'model', tools: 'declarative',
      implementation: { name: 'built-fixture', version: '1' },
    },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
    async *stream(request) {
      modelCalls++
      const text = request.messages.flatMap(message => message.content)
        .filter(block => block.type === 'text').map(block => block.text).join('\n')
      const content = text.includes('Return ONLY JSON') ? JSON.stringify({ patches: [{
        relativePath: 'userland/prompts/candidate.txt', content: 'CANDIDATE_ACTIVE\n',
        audit: { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Use the requested format', regressionRisks: [] },
      }] }) : text.includes('CANDIDATE_ACTIVE') ? 'OK' : 'wrong'
      yield { type: 'block-end', index: 0, block: { type: 'text', text: content } }
      yield { type: 'usage', usage: { inputTokens: 4, outputTokens: 4 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  })
  const profilesDirectory = join(root, 'profiles')
  await ctx.plugin(SelfImprovingHarness, {
    enabled: true, maxRounds: 1, tauPar: 1, candidateCount: 1, rho: 0.1, costBudget: 1000,
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), ledgerMaxRecords: 256,
    gitRoot: root, profilesDirectory, driverId: 'built-fixture', catalogDirectory,
    campaignId: 'built-campaign', partitionSeed: 'built-campaign', repetitions: 1,
    markActor: 'built-host', identityDriverId: 'built-fixture', identityModelId: 'fixed-model',
  })
  const result = await ctx.alairaSelfImproving.start()
  assert.equal(result.summaries[0]?.decision, 'promoted')
  const store = await ModelHarnessProfileStore.open(profilesDirectory, root)
  const pointer = await ActiveHarnessPointer.open(pointerPath(profilesDirectory, identityKey({
    driverId: 'built-fixture', modelId: 'fixed-model',
  })), store)
  assert.ok(pointer.active?.markDigest)
  const ledger = await ExperimentLedger.open(join(root, 'ledger.sqlite'), 256)
  try {
    assert.equal(getMarks(ledger)[0]?.gateVersion, 'gamma-3')
    const accepted = ledger.read().find(row => row.payload.kind === 'candidate' && row.payload.entry.decision === 'accept')
    assert.equal(accepted?.payload.entry.auditRecord.phase, 'started')
    assert.equal(accepted?.payload.entry.auditRecord.usage, undefined)
  } finally { ledger.close() }
  await store.withSnapshot(pointer.active.profileDigest, join(root, 'snapshots'), async (snapshot) => {
    assert.equal(await readFile(join(snapshot, 'userland/prompts/candidate.txt'), 'utf8'), 'CANDIDATE_ACTIVE\n')
  })
  assert.equal(await readFile(join(root, 'userland/prompts/base.txt'), 'utf8'), 'AUTHORING_BASE\n')
  const journal = await SelfImprovingJournal.open(join(root, 'journal.sqlite'))
  let totalTokens
  try {
    const observations = journal.readSteps().filter(row => row.step === 'cost_observation' || row.step === 'evaluation_interrupted')
    assert.ok(observations.every(row => row.payload.unit === 'tokens' && row.payload.complete === true))
    assert.equal(observations.find(row => row.payload.stage === 'proposer')?.payload.total, 8)
    assert.equal(observations.reduce((sum, row) => sum + row.payload.modelCalls, 0), modelCalls)
    totalTokens = observations.reduce((sum, row) => sum + row.payload.total, 0)
    assert.equal(totalTokens, modelCalls * 8)
    assert.equal(journal.readSteps().filter(row => row.step === 'cost_start').length, observations.length)
  } finally { journal.close() }
  console.log(JSON.stringify({ decision: result.summaries[0].decision, marked: true, authoringPreserved: true, modelCalls, totalTokens }))
} finally {
  await ctx.fiber.dispose()
  assert.ok(root.startsWith(prefix))
  await rm(root, { recursive: true, force: true })
}
