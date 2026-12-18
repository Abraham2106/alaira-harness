/** Help components through the composed campaign (MOCK evaluator): budgetMeter needs run.taskTokenBudget, exitCheck does not. */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from '../harness.ts'
import { parseLauncherConfig } from '../../src/launcher/config.ts'
import { runCampaignFromConfig, type CampaignRunSeams } from '../../src/launcher/compose.ts'
import { ScriptedTaskEvaluator } from '../contracts/doubles.ts'

const fixtures = fileURLToPath(new URL('../fixtures/launcher/', import.meta.url))

/** A base profile carrying `components`, run once with no proposals; returns the patch texts the evaluator saw. */
async function campaign(components: object, taskTokenBudget?: number) {
  const dir = mkdtempSync(join(tmpdir(), 'alaira-help-compose-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const base = join(dir, 'base')
  cpSync(join(fixtures, 'base'), base, { recursive: true })
  mkdirSync(join(base, 'userland', 'harness'), { recursive: true })
  writeFileSync(join(base, 'userland', 'harness', 'components.json'), JSON.stringify(components))
  const profile = JSON.parse(readFileSync(join(fixtures, 'harness-profile.json'), 'utf8')) as { surfaces: string[] }
  writeFileSync(join(dir, 'harness-profile.json'), JSON.stringify({ ...profile, surfaces: [...profile.surfaces, 'userland/harness'] }))
  writeFileSync(join(dir, 'candidates.json'), JSON.stringify({ rounds: [[]] }))
  const texts: string[] = []
  const fixture = new ScriptedTaskEvaluator({
    label: 'help-compose',
    respond: (_definition, patches) => {
      texts.push(...patches.map(patch => readFileSync(patch, 'utf8')))
      return { text: '{"status":"ok"}' }
    },
  })
  const auditedDshEvaluator: NonNullable<CampaignRunSeams['auditedDshEvaluator']> & { readonly taskTokenBudget?: number } = {
    ...(taskTokenBudget === undefined ? {} : { taskTokenBudget }),
    fingerprint: () => fixture.fingerprint(),
    async evaluate(definition, driver, request, authority, options) {
      return { ...await fixture.evaluate(definition, driver, request, authority, options), policyAudit: { state: 'complete', violations: 0 } }
    },
  }
  const config = parseLauncherConfig(JSON.stringify({
    version: 1, campaignId: 'help-compose', enabled: true,
    roots: { evaluator: join(dir, 'evaluator'), proposer: join(dir, 'proposer') },
    host: { kind: 'dsh-sdk', command: join(fixtures, 'scripted-runtime.mjs') },
    model: { provider: 'local', model: 'qwen2.5-coder-7b' },
    gpu: { vendor: 'nvidia', allowFallback: false, lockPath: join(dir, 'gpu.lock') },
    loop: { maxRounds: 1, candidateCount: 1, tauPar: 1 }, gate: { rho: 0.1 },
    run: {
      goal: 'make status tasks pass', catalogDirectory: join(fixtures, 'catalog'), partitionSeed: 'launcher-seed', repetitions: 1,
      ...(taskTokenBudget === undefined ? {} : { taskTokenBudget }),
      harnessProfile: join(dir, 'harness-profile.json'), baseProfileDirectory: base,
      identity: { driverId: 'scripted-driver', modelId: 'scripted-model' }, markActor: 'alaira-launcher',
      proposer: { kind: 'scripted', patchesFile: join(dir, 'candidates.json') },
    },
  }))
  await runCampaignFromConfig(config, { auditedDshEvaluator })
  return texts
}

it('refuses a budgetMeter profile in a campaign without run.taskTokenBudget before any evaluation', async () => {
  await expect(campaign({ budgetMeter: true })).rejects.toThrow('budgetMeter needs a campaign with a per-task token budget (run.taskTokenBudget)')
})

it('evaluates a budgetMeter profile when the campaign sets run.taskTokenBudget, and exitCheck without one', async () => {
  const meter = await campaign({ budgetMeter: true }, 40_000)
  expect(meter.length > 0).toBe(true)
  expect(meter.every(text => text.includes('- id: alaira-budget-meter'))).toBe(true)
  const check = await campaign({ exitCheck: true })
  expect(check.length > 0).toBe(true)
  expect(check.every(text => text.includes('- id: alaira-exit-check') && !text.includes('alaira-budget-meter'))).toBe(true)
})
