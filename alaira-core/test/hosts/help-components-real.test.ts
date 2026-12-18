/**
 * Help components on the audited route against a real DSH checkout (optional, like dsh-sdk-real.test.ts): the source
 * DSH CLI, the real tool policy and audited SDK server, workspace policy v3 with a task budget, and a keyless probe
 * model that answers with what reached its requests. MOCK model, no network. Set ALAIRA_DSH_CHECKOUT to run it.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, it } from '../harness.ts'
import { DshSdkTaskEvaluator } from '../../src/hosts/dsh-sdk/evaluator.ts'
import { profilePatchText, type HarnessComponents } from '../../src/hosts/dsh-sdk/profile-patch.ts'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'

const checkout = process.env.ALAIRA_DSH_CHECKOUT

it.skipIf(!checkout)('shows the budget note and the exit check to the model and keeps the policy audit complete', async () => {
  if (!checkout) throw new Error('ALAIRA_DSH_CHECKOUT is required')
  const dsh = resolve(checkout)
  const implementation = fileURLToPath(new URL('../../../', import.meta.url))
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP,
    DSH_TELEMETRY_DISABLED: '1', TSX_TSCONFIG_PATH: join(dsh, 'apps/cli/tsconfig.json'),
  }
  const driver = { metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } } } as const
  const arm = async (components: HarnessComponents, expected: string) => {
    const root = await mkdtemp(join(tmpdir(), 'alaira-help-components-'))
    try {
      const probe = join(root, 'probe.patch.yml')
      await writeFile(probe, `- insert:\n    - id: alaira-help-probe\n      name: ${JSON.stringify(fileURLToPath(new URL('./help-probe-model.mjs', import.meta.url)))}\n`)
      const evaluator = new DshSdkTaskEvaluator({
        launch: {
          nodePath: process.execPath,
          nodeArgs: ['--import', pathToFileURL(join(dsh, 'node_modules/tsx/dist/esm/index.mjs')).href],
          dshBin: join(dsh, 'apps/cli/src/bin.ts'),
          patches: [join(dsh, 'apps/cli/src/sdk-source.cordis.patch.yml'), probe,
            join(implementation, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml')],
          env,
        },
        workRoot: join(root, 'work'), timeouts: { initializeMs: 180_000, requestMs: 120_000 }, turnTimeoutMs: 180_000,
        taskTokenBudget: 1000,
        isolatedAudit: {
          auditModule: join(dsh, 'packages/alaira/audit/src/index.ts'),
          policyModule: join(implementation, 'packages/alaira/tool-policy/src/index.ts'),
          lockedBridge: join(implementation, 'alaira-core/hosts-patches/sdk-workspace-evaluation-policy-v3.mjs'),
          sdkServer: join(implementation, 'packages/sdk/server/src/index.ts'),
          revision: 'help-components-test', maxRecords: 1000,
          classes: { read: 'read-only', glob: 'read-only', grep: 'read-only' },
        },
      })
      const task = parseTaskManifest({
        suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'help-components', version: '1.0.0', title: 'Help components probe',
        modality: 'text', input: { instructions: 'Give the probe response.', fixtures: {} },
        verifier: { kind: 'exact-text', expected },
        metric: { name: 'fixture', unit: 'ratio' }, requires: ['text'],
      }, 'help-components-fixture')
      return await evaluator.evaluate(task, driver, { provider: 'alaira-help-probe', model: 'help-probe', maxTokens: 128 },
        { signal: AbortSignal.timeout(300_000), alive: () => true }, { canonicalProfilePatch: profilePatchText('Answer briefly.', components) })
    } catch (error) {
      throw new Error(`arm ${JSON.stringify(components)}: ${(error as Error).message}`, { cause: error })
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
  // Base arm: no component, one final answer and no note.
  const base = await arm({}, 'draft meter=none')
  expect(base.verification.status).toBe('pass')
  expect(base.policyAudit).toEqual({ state: 'complete', violations: 0 })
  expect(base.cost.modelCalls).toBe(1)
  // Help arm: the first request carries the 0-token note; the final answer is followed by the reminder and a second
  // request with the note at 5 tokens (v3's count of the first call). Still one turn and a complete audit.
  const help = await arm({ budgetMeter: true, exitCheck: true }, 'checked=true meter=5/1000 notes=2')
  expect(help.verification.status).toBe('pass')
  expect(help.policyAudit).toEqual({ state: 'complete', violations: 0 })
  expect(help.cost.modelCalls).toBe(2)
  expect(help.cost.total).toBe(12)
}, 900_000)
