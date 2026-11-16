/** Compiled-lib files/git probe. Not G4 C0 PASS. No GPU. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  DockerEvaluationRunner,
  EvaluationRuns,
  GitSnapshotter,
  ModelTaskEvaluator,
  NativeEvaluationSession,
  loadTaskCatalog,
} from '@deepseek-ai/dsh-alaira-task-suite'

const greeting = 'Hello, Alaira!\n'
const gitExe = [
  process.env.ALAIRA_EVAL_GIT,
  'C:\\Program Files\\Git\\cmd\\git.exe',
  'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
].find(value => typeof value === 'string' && existsSync(value))
const catalog = loadTaskCatalog(join(dirname(fileURLToPath(import.meta.url)), '../../tasks'))

function chunksFor(path, text) {
  return [
    [
      { type: 'block-end', index: 0, block: { type: 'tool-call', id: brandString('w1'), name: 'write_file', arguments: JSON.stringify({ path, text }) } },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ],
    [
      { type: 'block-end', index: 0, block: { type: 'text', text: 'done' } },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  ]
}

async function withEvaluator(chunks, fn) {
  const prefix = join(tmpdir(), 'alaira-compiled-native-')
  const root = await mkdtemp(prefix)
  const ctx = new Context()
  let runs
  try {
    await ctx.plugin(Audit, { path: join(root, 'audit.sqlite'), maxRecords: 64 })
    runs = new EvaluationRuns(join(root, 'runs.sqlite'))
    const runner = new DockerEvaluationRunner({
      executable: join(root, 'missing-docker.exe'),
      image: `sha256:${'0'.repeat(64)}`,
    })
    let turn = 0
    const driver = {
      metadata: {
        apiVersion: 1, id: brandString('compiled-native-fixture'), kind: 'model', tools: 'declarative',
        implementation: { name: 'compiled-native-fixture', version: '1' },
      },
      async *stream() { for (const chunk of chunks[turn++] ?? []) yield chunk },
      async listModels() { return [] },
      async resolveModel(provider, model) { return { provider, id: model, name: model } },
      async dispose() {},
    }
    const controller = new AbortController()
    const evaluator = new ModelTaskEvaluator(
      ctx.alairaAudit, runs, runner, gitExe ? new GitSnapshotter(gitExe) : undefined,
    )
    const request = { provider: 'fixture', model: 'fixture', messages: [{ role: 'user', content: [{ type: 'text', text: 'write' }] }] }
    const authority = {
      actor: brandString('evaluation-host'), policy: 'compiled-native',
      signal: controller.signal, alive: () => !controller.signal.aborted,
    }
    return await fn({ evaluator, driver, request, authority, runner })
  } finally {
    runs?.close()
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  }
}

const sessionRoot = await mkdtemp(join(tmpdir(), 'alaira-compiled-open-'))
const openRunner = new DockerEvaluationRunner({
  executable: join(sessionRoot, 'missing-docker.exe'),
  image: `sha256:${'0'.repeat(64)}`,
})
const session = await openRunner.openSession({ 'prompt.txt': 'seed\n' })
assert.equal(session instanceof NativeEvaluationSession, true)
assert.equal(await session.readFile('prompt.txt'), 'seed\n')
await session.writeFile('src/greeting.txt', greeting)
assert.equal(await session.readFile('src/greeting.txt'), greeting)
assert.equal((await session.close()).cleanupConfirmed, true)
await rm(sessionRoot, { recursive: true, force: true })

const filesPass = await withEvaluator(chunksFor('src/greeting.txt', greeting), async live =>
  live.evaluator.evaluate(catalog.get('files-greeting', '1.0.0'), live.driver, live.request, live.authority))
const filesFail = await withEvaluator(chunksFor('src/greeting.txt', 'wrong\n'), async live =>
  live.evaluator.evaluate(catalog.get('files-greeting', '1.0.0'), live.driver, live.request, live.authority))
assert.equal(filesPass.verification.status, 'pass')
assert.equal(filesFail.verification.status, 'fail')
assert.ok(filesPass.steps > 0 && filesFail.steps > 0)

const gitRows = []
if (gitExe) {
  for (const version of ['1.0.0', '1.0.1']) {
    const result = await withEvaluator(chunksFor('src/greeting.txt', greeting), async live =>
      live.evaluator.evaluate(catalog.get('git-snapshot', version), live.driver, live.request, live.authority))
    assert.equal(result.verification.status, 'pass', `git-snapshot@${version}`)
    gitRows.push({ id: 'git-snapshot', version, status: result.verification.status, steps: result.steps })
  }
} else {
  const result = await withEvaluator(chunksFor('src/greeting.txt', greeting), async live =>
    live.evaluator.evaluate(catalog.get('git-snapshot', '1.0.0'), live.driver, live.request, live.authority))
  assert.equal(result.verification.status, 'unsupported')
  gitRows.push({ id: 'git-snapshot', version: '1.0.0', status: result.verification.status, steps: result.steps })
}

const receipt = {
  compiledLib: true,
  nativeSessionWithoutDocker: true,
  gitExePresent: Boolean(gitExe),
  rows: [
    { id: 'files-greeting', version: '1.0.0', status: filesPass.verification.status, steps: filesPass.steps },
    { id: 'files-greeting', version: '1.0.0', status: filesFail.verification.status, steps: filesFail.steps },
    ...gitRows,
  ],
}
console.log(JSON.stringify(receipt))
