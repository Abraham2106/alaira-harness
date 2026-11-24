/** Files/git complete without Docker: native session + GitSnapshotter. Not G4 C0 PASS. */
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AuditActorId } from '@deepseek-ai/dsh-alaira-audit'
import type { ModelDriver, DriverId } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { StreamChunk, ToolCallId } from '@deepseek-ai/dsh-llm'
import { DockerEvaluationRunner } from '../src/isolation.ts'
import { NativeEvaluationSession } from '../src/native-workspace.ts'
import { EvaluationRuns } from '../src/runs.ts'
import { GitSnapshotter } from '../src/git-snapshot.ts'
import { ModelTaskEvaluator } from '../src/model-evaluation.ts'
import { loadTaskCatalog } from '../src/catalog.ts'

const catalog = loadTaskCatalog(join(import.meta.dirname, '../tasks'))
const greeting = 'Hello, Alaira!\n'
const gitExe = [
  process.env.ALAIRA_EVAL_GIT,
  'C:\\Program Files\\Git\\cmd\\git.exe',
  'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
].find(value => typeof value === 'string' && existsSync(value))

function writeThenStop(path: string, text: string): StreamChunk[][] {
  return [
    [
      { type: 'block-end', index: 0, block: { type: 'tool-call', id: brandString<ToolCallId>('w1'), name: 'write_file', arguments: JSON.stringify({ path, text }) } },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ],
    [
      { type: 'block-end', index: 0, block: { type: 'text', text: 'done' } },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  ]
}

async function liveEvaluator(chunks: StreamChunk[][]) {
  const prefix = join(tmpdir(), 'alaira-native-ws-')
  const root = await mkdtemp(prefix)
  const ctx = new Context()
  await ctx.plugin(Audit, { path: join(root, 'audit.sqlite'), maxRecords: 64 })
  const runs = new EvaluationRuns(join(root, 'runs.sqlite'))
  onTestFinished(async () => {
    runs.close()
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  })
  const runner = new DockerEvaluationRunner({
    executable: join(root, 'missing-docker.exe'),
    image: `sha256:${'0'.repeat(64)}`,
  })
  const turn = { index: 0 }
  const driver: ModelDriver = {
    metadata: {
      apiVersion: 1, id: brandString<DriverId>('native-ws-fixture'), kind: 'model', tools: 'declarative',
      implementation: { name: 'native-ws-fixture', version: '1' },
    },
    async *stream() { for (const chunk of chunks[turn.index++] ?? []) yield chunk },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
  }
  const controller = new AbortController()
  const authority = {
    actor: brandString<AuditActorId>('evaluation-host'),
    policy: 'native-workspace',
    signal: controller.signal,
    alive: () => !controller.signal.aborted,
  }
  const request = { provider: 'fixture', model: 'fixture', messages: [{ role: 'user' as const, content: [{ type: 'text' as const, text: 'write' }] }] }
  const git = gitExe ? new GitSnapshotter(gitExe) : undefined
  const evaluator = new ModelTaskEvaluator(ctx.alairaAudit, runs, runner, git)
  return { evaluator, driver, authority, request, runner }
}

it('limits the no-Docker fallback to an in-memory file session and denies process execution', async () => {
  const prefix = join(tmpdir(), 'alaira-native-open-')
  const root = await mkdtemp(prefix)
  onTestFinished(async () => { await rm(root, { recursive: true, force: true }) })
  const runner = new DockerEvaluationRunner({
    executable: join(root, 'missing-docker.exe'),
    image: `sha256:${'0'.repeat(64)}`,
  })
  const session = await runner.openSession({ 'prompt.txt': 'seed\n' })
  expect(session).toBeInstanceOf(NativeEvaluationSession)
  expect('exec' in session).toBe(false)
  expect(await session.readFile('prompt.txt')).toBe('seed\n')
  await session.writeFile('src/greeting.txt', greeting)
  expect(await session.readFile('src/greeting.txt')).toBe(greeting)

  const sentinel = join(root, 'host-process-ran.txt')
  const nodeSource = `require('node:fs').writeFileSync(${JSON.stringify(sentinel)}, 'executed')`
  const execution = await runner.run(`node -e ${JSON.stringify(nodeSource)}`)
  expect(execution).toMatchObject({
    status: 'unsupported', stdout: '', exitCode: null, container: null, cleanupConfirmed: true,
  })
  expect(existsSync(sentinel)).toBe(false)
  expect((await session.close()).cleanupConfirmed).toBe(true)
})

it('files-greeting completes on the artifact without Docker (pass and fail)', async () => {
  const pass = await liveEvaluator(writeThenStop('src/greeting.txt', greeting))
  const passed = await pass.evaluator.evaluate(catalog.get('files-greeting', '1.0.0'), pass.driver, pass.request, pass.authority)
  expect(passed.verification.status).toBe('pass')
  expect(passed.steps).toBeGreaterThan(0)

  const fail = await liveEvaluator(writeThenStop('src/greeting.txt', 'nope\n'))
  const failed = await fail.evaluator.evaluate(catalog.get('files-greeting', '1.0.0'), fail.driver, fail.request, fail.authority)
  expect(failed.verification.status).toBe('fail')
  expect(failed.steps).toBeGreaterThan(0)
})

it.skipIf(!gitExe)('git-snapshot 1.0.0 and 1.0.1 complete without Docker when git.exe is present', async () => {
  const add = await liveEvaluator(writeThenStop('src/greeting.txt', greeting))
  const addResult = await add.evaluator.evaluate(catalog.get('git-snapshot', '1.0.0'), add.driver, add.request, add.authority)
  expect(addResult.verification.status).toBe('pass')

  const modify = await liveEvaluator(writeThenStop('src/greeting.txt', greeting))
  const modifyResult = await modify.evaluator.evaluate(catalog.get('git-snapshot', '1.0.1'), modify.driver, modify.request, modify.authority)
  expect(modifyResult.verification.status).toBe('pass')

  const noop = await liveEvaluator(writeThenStop('src/greeting.txt', 'Hello\n'))
  const noopResult = await noop.evaluator.evaluate(catalog.get('git-snapshot', '1.0.1'), noop.driver, noop.request, noop.authority)
  expect(noopResult.verification.status).toBe('fail')
  expect(noopResult.steps).toBeGreaterThan(0)
}, 30_000)

it.skipIf(gitExe)('git-snapshot stays fail-closed when git.exe is missing', async () => {
  const live = await liveEvaluator(writeThenStop('src/greeting.txt', greeting))
  const result = await live.evaluator.evaluate(catalog.get('git-snapshot', '1.0.0'), live.driver, live.request, live.authority)
  expect(result.verification.status).toBe('unsupported')
  expect(result.steps).toBe(0)
})
