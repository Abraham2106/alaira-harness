/** run.taskTokenBudget: off by default, recorded only when set, and a budget stop counts as a model fail. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from '../harness.ts'
import { parseLauncherConfig } from '../../src/launcher/config.ts'
import { runCampaignFromConfig, type CampaignRunSeams } from '../../src/launcher/compose.ts'
import { ScriptedTaskEvaluator } from '../contracts/doubles.ts'
import { readRunManifest } from '../../src/events/manifest.ts'
import { DatabaseSync } from 'node:sqlite'
import { TASK_TOKEN_BUDGET_STOP } from '../../src/hosts/dsh-sdk/index.ts'

const fixtures = fileURLToPath(new URL('../fixtures/launcher/', import.meta.url))

function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'alaira-task-budget-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function config(dir: string, taskTokenBudget?: number) {
  return parseLauncherConfig(JSON.stringify({
    version: 1, campaignId: 'h3-pilot', enabled: true,
    roots: { evaluator: join(dir, 'evaluator'), proposer: join(dir, 'proposer') },
    host: { kind: 'dsh-sdk', command: join(fixtures, 'scripted-runtime.mjs') },
    model: { provider: 'local', model: 'qwen2.5-coder-7b' },
    gpu: { vendor: 'nvidia', allowFallback: false, lockPath: join(dir, 'gpu.lock') },
    loop: { maxRounds: 1, candidateCount: 2, tauPar: 1 },
    gate: { rho: 0.1 },
    run: {
      goal: 'make status tasks pass', catalogDirectory: join(fixtures, 'catalog'), partitionSeed: 'launcher-seed', repetitions: 1,
      ...(taskTokenBudget === undefined ? {} : { taskTokenBudget }),
      harnessProfile: join(fixtures, 'harness-profile.json'), baseProfileDirectory: join(fixtures, 'base'),
      identity: { driverId: 'scripted-driver', modelId: 'scripted-model' }, markActor: 'alaira-launcher',
      proposer: { kind: 'scripted', patchesFile: join(fixtures, 'patches.json') },
    },
  }))
}

/** Every task ends as the DSH evaluator reports a budget stop: a fail with the distinct detail and no artifact. */
function budgetStopping(taskTokenBudget?: number): NonNullable<CampaignRunSeams['evaluator']> & { readonly taskTokenBudget?: number } {
  const fixture = new ScriptedTaskEvaluator({ label: 'task-budget', respond: () => ({ text: '{"status":"pending"}' }) })
  return {
    ...(taskTokenBudget === undefined ? {} : { taskTokenBudget }),
    fingerprint: () => fixture.fingerprint(),
    async evaluate(...args) {
      const observed = await fixture.evaluate(...args)
      return { ...observed, executionComplete: false, verification: { ...observed.verification, status: 'fail', detail: TASK_TOKEN_BUDGET_STOP,
        artifactHash: null, checks: [], metricValue: 0 } }
    },
  }
}

it('rejects a configured budget that the evaluator does not enforce and rejects invalid values', async () => {
  for (const invalid of [0, -5, 2.5]) expect(() => config(temp(), invalid)).toThrow('taskTokenBudget')
  await expect(runCampaignFromConfig(config(temp(), 40_000), { evaluator: budgetStopping() })).rejects.toThrow('does not enforce run.taskTokenBudget')
  await expect(runCampaignFromConfig(config(temp(), 40_000), { evaluator: budgetStopping(30_000) })).rejects.toThrow('does not enforce run.taskTokenBudget')
})

it('records the budget in the run plan only when set and counts budget stops as model fails, not errors', async () => {
  const unsetDir = temp()
  const unset = await runCampaignFromConfig(config(unsetDir), { evaluator: budgetStopping() })
  const unsetManifest = await readRunManifest(join(unset.campaignDir, 'manifest.json'))
  expect(unsetManifest !== null && 'taskTokenBudget' in unsetManifest.plan).toBe(false)

  const dir = temp()
  const evaluator = budgetStopping(40_000)
  const output = await runCampaignFromConfig(config(dir, 40_000), { evaluator })
  const manifest = await readRunManifest(join(output.campaignDir, 'manifest.json'))
  expect(manifest?.plan.taskTokenBudget).toBe(40_000)
  // The plan digest names the evaluation plan; the budget is evaluator behaviour and travels with its fingerprint.
  expect(manifest?.plan.planDigest).toBe(unsetManifest?.plan.planDigest)
  expect(output.result.stopReason).not.toBe('baseline_incomplete')
  expect(output.result.stopReason).not.toBe('evaluation_interrupted')
  const db = new DatabaseSync(join(output.campaignDir, 'evidence.sqlite'), { readOnly: true })
  try {
    const rows = db.prepare('select status from observations').all() as { status: string | null }[]
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expect(row.status).toBe('fail')
  } finally { db.close() }
})

it('accepts a budget the audited DSH evaluator enforces in its host, so each stopped task stays audited', async () => {
  const audited = (taskTokenBudget: number): NonNullable<CampaignRunSeams['auditedDshEvaluator']> & { readonly taskTokenBudget: number } => {
    const stopping = budgetStopping(taskTokenBudget)
    return {
      taskTokenBudget,
      fingerprint: () => stopping.fingerprint(),
      async evaluate(...args) { return { ...await stopping.evaluate(...args), policyAudit: { state: 'complete', violations: 0 } } },
    }
  }
  const output = await runCampaignFromConfig(config(temp(), 40_000), { auditedDshEvaluator: audited(40_000) })
  expect(output.result.stopReason).not.toBe('baseline_incomplete')
  const manifest = await readRunManifest(join(output.campaignDir, 'manifest.json'))
  expect(manifest?.plan.taskTokenBudget).toBe(40_000)
  await expect(runCampaignFromConfig(config(temp(), 40_000), { auditedDshEvaluator: audited(30_000) }))
    .rejects.toThrow('does not enforce run.taskTokenBudget')
})
