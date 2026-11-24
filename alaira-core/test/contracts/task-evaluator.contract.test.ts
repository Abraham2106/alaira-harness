/** Approved `TaskEvaluatorPort` implementations in the core, run through the shared contract (ADR-D5). */
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { onTestFinished } from '../harness.ts'
import { DshSdkTaskEvaluator } from '../../src/hosts/dsh-sdk/index.ts'
import { loadTaskCatalog } from '../../src/tasks/catalog.ts'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import type { ModelDriverPort } from '../../src/tasks/ports.ts'
import { taskEvaluatorContract, type EvaluatorScenario } from './task-evaluator.contract.ts'
import { ScriptedTaskEvaluator } from './doubles.ts'
import type { CandidateArtifact, TaskDefinition } from '../../src/tasks/types.ts'

const fake = fileURLToPath(new URL('../hosts/fake-dsh.mjs', import.meta.url))
const catalog = loadTaskCatalog(fileURLToPath(new URL('../../catalogs/confirmatory-alaira-owned', import.meta.url)))
const fileTask = catalog.list().find(entry => entry.manifest.id === 'files-greeting')
if (!fileTask) throw new Error('fixture catalog lost files-greeting')
const expectedFiles = Object.fromEntries(Object.entries(
  (fileTask.manifest.verifier as { expected: Record<string, { text: string }> }).expected,
).map(([path, spec]) => [path, spec.text]))

const scripts: Record<EvaluatorScenario, Record<string, unknown>> = {
  'text-correct': { text: '{"status":"ok"}' },
  'text-wrong': { text: '{"status":"nope"}' },
  'unmetered': { text: '{"status":"ok"}', usage: false },
  'files-written': { text: 'done', files: expectedFiles },
  'files-idle': { text: 'done' },
  'crash-after-spend': { crashOnPrompt: true },
}

const driver: ModelDriverPort = {
  metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } },
}

async function workRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'alaira-c-evaluator-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  return root
}

taskEvaluatorContract('DshSdkTaskEvaluator (scripted SDK runtime)', {
  textTask: parseTaskManifest({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'contract-json', version: '1.0.0', title: 'Reply with status JSON', modality: 'text',
    input: { instructions: 'Reply with {"status":"ok"} and nothing else.', fixtures: {} },
    verifier: { kind: 'json-subset', expected: { status: 'ok' } },
    limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
    metric: { name: 'subset-match', unit: 'ratio' },
    requires: ['text'],
  }, 'inline-contract-text'),
  fileTask,
  driver,
  request: { provider: 'local', model: 'fixture-model', maxTokens: 128 },
  authority: () => ({ signal: new AbortController().signal, alive: () => true }),
  async make(scenario) {
    const root = await workRoot()
    return {
      evaluator: new DshSdkTaskEvaluator({
        launch: { nodePath: process.execPath, dshBin: fake, env: { ...process.env, FAKE_DSH_SCRIPT: JSON.stringify(scripts[scenario]) } },
        workRoot: root,
        timeouts: { initializeMs: 20_000, requestMs: 20_000 },
      }),
      leftovers: async () => (await readdir(root)).filter(name => name.startsWith('eval-')),
    }
  },
  async fingerprintTriple() {
    const root = await workRoot()
    const make = (patches: readonly string[]) => new DshSdkTaskEvaluator({ launch: { nodePath: process.execPath, dshBin: fake, patches: [...patches] }, workRoot: root })
    return [make([]), make([]), make([fake])] as const
  },
})

const answers: Record<EvaluatorScenario, (definition: TaskDefinition) => CandidateArtifact> = {
  'text-correct': () => ({ text: '{"status":"ok"}' }),
  'text-wrong': () => ({ text: '{"status":"nope"}' }),
  'unmetered': () => ({ text: '{"status":"ok"}' }),
  'files-written': () => ({ files: expectedFiles }),
  'files-idle': () => ({ files: {} }),
  'crash-after-spend': () => ({ text: '' }),
}

taskEvaluatorContract('ScriptedTaskEvaluator (test double)', {
  textTask: parseTaskManifest({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'contract-json-double', version: '1.0.0', title: 'Reply with status JSON', modality: 'text',
    input: { instructions: 'Reply with {"status":"ok"} and nothing else.', fixtures: {} },
    verifier: { kind: 'json-subset', expected: { status: 'ok' } },
    limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
    metric: { name: 'subset-match', unit: 'ratio' },
    requires: ['text'],
  }, 'inline-contract-double'),
  fileTask,
  driver,
  request: { provider: 'local', model: 'fixture-model', maxTokens: 128 },
  authority: () => ({ signal: new AbortController().signal, alive: () => true }),
  async make(scenario) {
    return {
      evaluator: new ScriptedTaskEvaluator({ label: 'contract', respond: answers[scenario],
        metered: scenario !== 'unmetered', crash: scenario === 'crash-after-spend' }),
      leftovers: async () => [],
    }
  },
  async fingerprintTriple() {
    const make = (label: string) => new ScriptedTaskEvaluator({ label, respond: answers['text-correct'] })
    return [make('a'), make('a'), make('b')] as const
  },
})
