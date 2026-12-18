/** run.evaluationOnly through the composition root: parsing, the run manifest, the stop and resumption. */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from '../harness.ts'
import { parseLauncherConfig } from '../../src/launcher/config.ts'
import { runCampaignFromConfig } from '../../src/launcher/compose.ts'
import { readRunManifest } from '../../src/events/manifest.ts'
import { parseEventLog } from '../../src/events/log.ts'
import { SelfImprovingJournal } from '../../src/loop/journal.ts'
import { ScriptedTaskEvaluator } from '../contracts/doubles.ts'

const fixtures = fileURLToPath(new URL('../fixtures/launcher/', import.meta.url))

function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'alaira-eval-only-launcher-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function input(dir: string, run: Record<string, unknown> = {}, loop: Record<string, unknown> = {}) {
  return {
    version: 1, campaignId: 'eval-only', enabled: true,
    roots: { evaluator: join(dir, 'evaluator'), proposer: join(dir, 'proposer') },
    host: { kind: 'dsh-sdk', command: join(fixtures, 'scripted-runtime.mjs') },
    model: { provider: 'local', model: 'qwen2.5-coder-7b' },
    gpu: { vendor: 'nvidia', allowFallback: false, lockPath: join(dir, 'gpu.lock') },
    loop: { maxRounds: 1, candidateCount: 2, tauPar: 1, ...loop },
    gate: { rho: 0.1 },
    events: { jsonl: true },
    run: {
      goal: 'measure the starting profile', catalogDirectory: join(fixtures, 'catalog'), partitionSeed: 'launcher-seed', repetitions: 1,
      harnessProfile: join(fixtures, 'harness-profile.json'), baseProfileDirectory: join(fixtures, 'base'),
      identity: { driverId: 'scripted-driver', modelId: 'scripted-model' }, markActor: 'alaira-launcher',
      proposer: { kind: 'scripted', patchesFile: join(fixtures, 'patches.json') },
      ...run,
    },
  }
}

it('accepts only an explicit true and adds no key when the field is omitted', () => {
  const dir = temp()
  const omitted = parseLauncherConfig(JSON.stringify(input(dir)))
  expect(omitted.run !== undefined && 'evaluationOnly' in omitted.run).toBe(false)
  expect(parseLauncherConfig(JSON.stringify(input(dir, { evaluationOnly: true }))).run?.evaluationOnly).toBe(true)
  for (const evaluationOnly of [false, 'true', 1, null]) {
    expect(() => parseLauncherConfig(JSON.stringify(input(dir, { evaluationOnly })))).toThrow('run.evaluationOnly')
  }
})

it('a config without the field records the same plan keys as before', async () => {
  const dir = temp()
  // A zero budget stops before any dispatch; only the recorded plan matters here.
  const output = await runCampaignFromConfig(parseLauncherConfig(JSON.stringify(input(dir, {}, { costBudget: 0 }))),
    { evaluator: new ScriptedTaskEvaluator({ label: 'eval-only-omitted', respond: () => ({ text: '{"status":"pending"}' }) }) })
  expect(output.result.stopReason).toBe('cost_budget')
  const manifest = await readRunManifest(join(output.campaignDir, 'manifest.json'))
  expect(Object.keys(manifest!.plan)).toEqual(['planDigest', 'repetitions', 'outcomeProtocol'])
})

it('alaira run with evaluationOnly evaluates once, records the mode, and resumes without measuring again', async () => {
  const dir = temp()
  let calls = 0
  const evaluator = new ScriptedTaskEvaluator({ label: 'eval-only', respond: () => {
    calls++
    return { text: '{"status":"pending"}' }
  } })
  const config = parseLauncherConfig(JSON.stringify(input(dir, { evaluationOnly: true })))
  const output = await runCampaignFromConfig(config, { evaluator })
  expect(output.result).toMatchObject({ stopReason: 'evaluation_only', roundsCompleted: 0 })
  expect(output.profileAfter).toBe(output.profileBefore)
  expect(calls).toBeGreaterThan(0)
  const manifest = await readRunManifest(join(output.campaignDir, 'manifest.json'))
  expect(manifest?.plan.evaluationOnly).toBe(true)
  expect(existsSync(join(output.campaignDir, 'proposals'))).toBe(false)
  const journalPath = join(output.campaignDir, 'journal.sqlite')
  const stepsOf = async () => (await SelfImprovingJournal.readSnapshot(journalPath)).map(row => row.step)
  const steps = await stepsOf()
  expect(steps).toEqual(['round_start', 'cost_start', 'cost_observation', 'evaluate', 'campaign_stop'])

  // The stop reaches the event log and the report as its own code; the event catalog keeps only code-like reasons.
  const stopEvents = parseEventLog(readFileSync(output.eventsPath, 'utf8')).filter(event => event.type === 'campaign.stopped')
  expect(stopEvents.map(event => event.attributes.reason)).toEqual(['evaluation_only'])
  expect(readFileSync(output.reportPath, 'utf8')).toContain('terminó (evaluation_only)')

  const measured = calls
  const again = await runCampaignFromConfig(config, { evaluator })
  expect(again.result.stopReason).toBe('evaluation_only')
  expect(again.manifestDigest).toBe(output.manifestDigest)
  expect(calls).toBe(measured)
  expect(await stepsOf()).toEqual(steps)

  // Dropping the flag would turn a measured campaign into a proposing one; the recorded plan refuses that.
  const proposing = parseLauncherConfig(JSON.stringify(input(dir)))
  await expect(runCampaignFromConfig(proposing, { evaluator })).rejects.toThrow('configuration changed')
  expect(calls).toBe(measured)
})

it('evaluationOnly ignores maxRounds and never builds the proposer, so an OpenRouter proposer needs no key', async () => {
  const dir = temp()
  const saved = process.env.OPENROUTER_API_KEY
  delete process.env.OPENROUTER_API_KEY
  onTestFinished(() => { if (saved !== undefined) process.env.OPENROUTER_API_KEY = saved })
  const evaluator = new ScriptedTaskEvaluator({ label: 'eval-only-rounds', respond: () => ({ text: '{"status":"pending"}' }) })
  const config = parseLauncherConfig(JSON.stringify(input(dir,
    { evaluationOnly: true, proposer: { kind: 'openrouter', model: 'test/model', maxTokens: 512 } }, { maxRounds: 5 })))
  const output = await runCampaignFromConfig(config, { evaluator })
  expect(output.result).toMatchObject({ stopReason: 'evaluation_only', roundsCompleted: 0 })
  expect(existsSync(join(output.campaignDir, 'proposals'))).toBe(false)
})

it('a campaign started without evaluationOnly cannot be resumed as an evaluation-only one', async () => {
  const dir = temp()
  const evaluator = new ScriptedTaskEvaluator({ label: 'eval-only-late', respond: () => ({ text: '{"status":"pending"}' }) })
  // A zero budget stops before any dispatch, so the first run only records the plan.
  const first = await runCampaignFromConfig(parseLauncherConfig(JSON.stringify(input(dir, {}, { costBudget: 0 }))), { evaluator })
  expect(first.result.stopReason).toBe('cost_budget')
  const late = parseLauncherConfig(JSON.stringify(input(dir, { evaluationOnly: true }, { costBudget: 0 })))
  await expect(runCampaignFromConfig(late, { evaluator })).rejects.toThrow('configuration changed')
})
