/** Fixture campaign → ledger rows → product export → protocol analysis. Not C0–C7. Isolated temp home. */
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import HarnessProfileAdmission from '@deepseek-ai/dsh-alaira-harness-profile'
import DriverRegistry from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { DriverId, ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { StreamChunk } from '@deepseek-ai/dsh-llm'
import { consumeSanitizedLineageJsonl, evaluateSyntheticPairedStudy, SYNTHETIC_PIPELINE_LABEL } from '../../protocol/src/lineage-export-analysis.ts'
import { initFixtureGitRepo } from '../../proposer/src/worktree.ts'
import { parseTaskManifest } from '../../task-suite/src/manifest.ts'
import { resolveSelfImprovingLineageExportHttp } from '../../self-improving-lineage/src/index.ts'
import { SelfImprovingHarness, startSelfImprovingCampaignFromHost } from '../src/index.ts'

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../')
const preregPath = join(workspace, 'alaira/archivo/planificacion/evidencias/G4-preregistration-2026-11-12.json')

const profileConfig = {
  version: 1 as const,
  id: 'pipeline-host',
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

function answer(text: string, tokens = 4): StreamChunk[] {
  return [
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: tokens, outputTokens: tokens } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

async function writeCatalog(catalogDir: string): Promise<void> {
  await mkdir(catalogDir, { recursive: true })
  for (const id of ['task-a', 'task-b', 'task-c', 'task-d', 'task-e', 'task-f']) {
    const manifest = {
      suite: 'alaira-task-suite',
      suiteVersion: '1.0.0',
      id,
      version: '1.0.0',
      title: id,
      modality: 'text',
      input: { fixtures: {}, instructions: `Complete ${id}: respond with token-ok.` },
      verifier: { kind: 'exact-text', expected: 'token-ok', normalize: 'none' },
    }
    parseTaskManifest(manifest, `${id}.task.json`)
    await writeFile(join(catalogDir, `${id}.task.json`), `${JSON.stringify(manifest)}\n`, 'utf8')
  }
}

it('exports a fixture campaign ledger through the product path and analyzes synthetic pairs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-pipeline-export-'))
  onTestFinished(async () => { await rm(root, { recursive: true, force: true }) })
  await initFixtureGitRepo(root, { 'userland/prompts/base.txt': 'AUTHORING_BASE\n' })
  const catalogDirectory = join(root, 'catalog')
  await writeCatalog(catalogDirectory)

  let propose: 'costly' | 'good' = 'costly'
  const driver: ModelDriver = {
    metadata: {
      apiVersion: 1, id: brandString<DriverId>('pipeline-gate'), kind: 'model', tools: 'declarative',
      implementation: { name: 'pipeline-gate-fixture', version: '1' },
    },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
    async *stream(request) {
      const text = request.messages.flatMap(message => message.content)
        .filter(block => block.type === 'text').map(block => block.text).join('\n')
      if (text.includes('Return ONLY JSON for one harness patch candidate.')) {
        const content = propose === 'costly' ? 'CANDIDATE_COSTLY\n' : 'CANDIDATE_GOOD\n'
        const path = propose === 'costly' ? 'userland/prompts/costly.txt' : 'userland/prompts/good.txt'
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

  const ctx = new Context()
  await ctx.plugin(DriverRegistry)
  await ctx.plugin(Audit, { path: join(root, 'audit.sqlite'), maxRecords: 256 })
  await ctx.plugin(HarnessProfileAdmission, profileConfig)
  ctx.alairaDrivers.registerModel(driver)
  onTestFinished(async () => { await ctx.fiber.dispose() })

  const host = {
    enabled: true, maxRounds: 1, tauPar: 1, candidateCount: 1, rho: 0.1,
    journalPath: join(root, 'journal.sqlite'), ledgerPath: join(root, 'ledger.sqlite'), ledgerMaxRecords: 256,
    gitRoot: root, profilesDirectory: join(root, 'profiles'), driverId: 'pipeline-gate',
    catalogDirectory, partitionSeed: 'pipeline-export-split', repetitions: 1,
    markActor: 'pipeline-export-host', identityDriverId: 'pipeline-gate', identityModelId: 'fixed-model',
  }

  const costly = await startSelfImprovingCampaignFromHost(ctx, { ...host, campaignId: 'pipeline-costly' })
  expect(costly.summaries[0]).toMatchObject({ decision: 'kept', acceptedCount: 0, rejectedCount: 1 })
  propose = 'good'
  const accepted = await startSelfImprovingCampaignFromHost(ctx, { ...host, campaignId: 'pipeline-accept' })
  expect(accepted.summaries[0]).toMatchObject({ decision: 'promoted', acceptedCount: 1 })

  await ctx.plugin(SelfImprovingHarness, { ...host, campaignId: 'pipeline-export' })
  const exported = await ctx.alairaSelfImproving.exportLineageJsonl()
  const http = await resolveSelfImprovingLineageExportHttp(ctx)
  expect(http.status).toBe(200)
  expect(http.body).toBe(exported.jsonl)
  expect(http.sha256).toBe(exported.sha256)
  expect(http.records).toBe(exported.records)
  expect(exported.records).toBeGreaterThanOrEqual(3)

  const consumed = consumeSanitizedLineageJsonl(exported.jsonl)
  expect(consumed.forbiddenHits).toEqual([])
  expect(exported.jsonl).not.toContain('partitionMetrics')
  expect(exported.jsonl).not.toContain('heldOut')
  expect(exported.jsonl).not.toContain('apiKey')
  expect(exported.jsonl).not.toContain('sealedDecision')
  expect(consumed.candidates.some(row => row.decision === 'reject')).toBe(true)
  expect(consumed.candidates.some(row => row.decision === 'accept')).toBe(true)
  expect(consumed.marks.length).toBeGreaterThanOrEqual(1)
  expect(consumed.candidates.every(row => /^[a-f0-9]{64}$/.test(row.digest))).toBe(true)
  expect(consumed.gateSummary.accepted).toBeGreaterThanOrEqual(1)
  expect(consumed.gateSummary.rejected).toBeGreaterThanOrEqual(1)
  expect(consumed.gateSummary.rejectionBreakdown.R3).toBeGreaterThanOrEqual(1)

  const synthetic = evaluateSyntheticPairedStudy({
    label: SYNTHETIC_PIPELINE_LABEL,
    source: 'fixture-synthetic-vectors',
    notPreregistered: true,
    bootstrap: { seed: 'g4-pipeline-verification-synthetic-2026-11-12', resamples: 4000, alpha: 0.05 },
    comparisons: [
      {
        id: 'synthetic-A-not-C0C7',
        pairs: [
          { taskId: 'syn-1', baseline: 0, treatment: 1 },
          { taskId: 'syn-2', baseline: 0, treatment: 1 },
          { taskId: 'syn-3', baseline: 1, treatment: 0 },
          { taskId: 'syn-4', baseline: 0, treatment: 0 },
          { taskId: 'syn-5', baseline: 0, treatment: 1 },
          { taskId: 'syn-6', baseline: 1, treatment: 1 },
        ],
      },
      {
        id: 'synthetic-B-not-C0C7',
        pairs: [
          { taskId: 'syn-7', baseline: 0, treatment: 1 },
          { taskId: 'syn-8', baseline: 0, treatment: 1 },
          { taskId: 'syn-9', baseline: 0, treatment: 1 },
          { taskId: 'syn-10', baseline: 1, treatment: 1 },
        ],
      },
      {
        id: 'synthetic-C-tied-not-C0C7',
        pairs: [
          { taskId: 'syn-11', baseline: 1, treatment: 1 },
          { taskId: 'syn-12', baseline: 0, treatment: 0 },
        ],
      },
    ],
  })
  expect(synthetic.notC0C7).toBe(true)
  expect(synthetic.comparisons[0]?.mcnemar.pValue).toBeCloseTo(0.625, 12)

  const prereg = JSON.parse(await readFile(preregPath, 'utf8')) as { analysisPlan: { pairedStats: unknown } }
  expect(prereg.analysisPlan.pairedStats).toBeNull()
}, 90_000)
