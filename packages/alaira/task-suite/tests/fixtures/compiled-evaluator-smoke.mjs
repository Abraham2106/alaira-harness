// Test-only built-artifact probe; no app server, provider, GPU or Docker execution.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import { DockerEvaluationRunner, EvaluationRuns, ModelTaskEvaluator, parseTaskManifest } from '@deepseek-ai/dsh-alaira-task-suite'

const prefix = join(tmpdir(), 'alaira-compiled-evaluation-')
const root = await mkdtemp(prefix)
const ctx = new Context()
let runs
try {
  await ctx.plugin(Audit, { path: join(root, 'audit.sqlite'), maxRecords: 64 })
  runs = new EvaluationRuns(join(root, 'runs.sqlite'))
  const evaluator = new ModelTaskEvaluator(ctx.alairaAudit, runs, new DockerEvaluationRunner({
    executable: join(root, 'unused-docker'), image: `sha256:${'0'.repeat(64)}`,
  }))
  const task = parseTaskManifest({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'compiled-output', version: '1.0.0', title: 'Return OK',
    modality: 'text', input: { fixtures: {}, instructions: 'Return OK.' },
    verifier: { kind: 'exact-text', expected: 'OK', normalize: 'none' },
  })
  const driver = {
    metadata: {
      apiVersion: 1, id: 'compiled-fixture', kind: 'model', tools: 'declarative',
      implementation: { name: 'compiled-fixture', version: '1' },
    },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
    async *stream() {
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'OK' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const controller = new AbortController()
  const result = await evaluator.evaluate(task, driver, { provider: 'fixture', model: 'fixture', messages: [] }, {
    actor: 'compiled-host', policy: 'compiled-fixture', signal: controller.signal, alive: () => !controller.signal.aborted,
  })
  console.log(JSON.stringify({ status: result.verification.status, detail: result.verification.detail, steps: result.steps }))
  assert.equal(result.verification.status, 'pass')
} finally {
  runs?.close()
  await ctx.fiber.dispose()
  assert.ok(root.startsWith(prefix))
  await rm(root, { recursive: true, force: true })
}
