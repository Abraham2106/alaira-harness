/** DSH SDK evaluator against a scripted runtime that speaks the SDK wire protocol. No model and no DeepSeek Harness. */
import { chmod, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from '../harness.ts'
import { DshSdkEvaluationError, DshSdkRuntime, DshSdkTaskEvaluator, RpcProcess, RpcTransportError } from '../../src/hosts/dsh-sdk/index.ts'
import { evaluatorFileTask, evaluatorGitTask } from '../fixtures/eval-tasks.ts'
import { GitSnapshotter } from '../../src/tasks/git-snapshot.ts'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import type { ModelDriverPort } from '../../src/tasks/ports.ts'

const fake = fileURLToPath(new URL('./fake-dsh.mjs', import.meta.url))
const driver: ModelDriverPort = {
  metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } },
}
const authority = () => ({ signal: new AbortController().signal, alive: () => true })
const request = { provider: 'local', model: 'fixture-model', maxTokens: 128 }

it('rejects a complete protocol line larger than its configured bound', async () => {
  const rpc = new RpcProcess({
    command: process.execPath, args: [fake], maxLineBytes: 128,
    env: { ...process.env, FAKE_DSH_SCRIPT: JSON.stringify({ oversized: true }) },
  })
  try {
    const error = await rpc.request('initialize', {}, 10_000).then(() => undefined, (value: unknown) => value)
    expect(error).toBeInstanceOf(RpcTransportError)
    expect((error as Error).message).toMatch(/oversized protocol line/)
  } finally {
    await rpc.close(100)
  }
})

it('cancels a pending initialization request without waiting for its deadline', async () => {
  const rpc = new RpcProcess({
    command: process.execPath, args: [fake],
    env: { ...process.env, FAKE_DSH_SCRIPT: JSON.stringify({ stallInitialize: true }) },
  })
  try {
    const error = await rpc.request('initialize', {}, 10_000, AbortSignal.timeout(200))
      .then(() => undefined, (value: unknown) => value)
    expect(error).toBeInstanceOf(RpcTransportError)
    expect((error as Error).message).toMatch(/aborted/)
  } finally {
    await rpc.close(100)
  }
})

it('rejects an unbounded notification backlog before initialization completes', async () => {
  const rpc = new RpcProcess({
    command: process.execPath, args: [fake],
    env: { ...process.env, FAKE_DSH_SCRIPT: JSON.stringify({ flood: true }) },
  })
  try {
    const error = await rpc.request('initialize', {}, 10_000).then(() => undefined, (value: unknown) => value)
    expect(error).toBeInstanceOf(RpcTransportError)
    expect((error as Error).message).toMatch(/too many queued notifications/)
  } finally {
    await rpc.close(100)
  }
})

const textTask = parseTaskManifest({
  suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'sdk-json', version: '1.0.0', title: 'Reply with status JSON', modality: 'text',
  input: { instructions: 'Reply with {"status":"ok"} and nothing else.', fixtures: {} },
  verifier: { kind: 'json-subset', expected: { status: 'ok' } },
  limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
  metric: { name: 'subset-match', unit: 'ratio' },
  requires: ['text'],
}, 'inline-sdk-text')

const fileTask = evaluatorFileTask
const gitTask = evaluatorGitTask

async function evaluator(script: Record<string, unknown>, turnTimeoutMs?: number, git?: GitSnapshotter) {
  const workRoot = await mkdtemp(join(tmpdir(), 'alaira-dsh-sdk-'))
  onTestFinished(() => rm(workRoot, { recursive: true, force: true }))
  const recordTo = join(workRoot, 'launch.json')
  return {
    workRoot,
    recordTo,
    evaluator: new DshSdkTaskEvaluator({
      launch: { nodePath: process.execPath, dshBin: fake, env: { ...process.env, FAKE_DSH_SCRIPT: JSON.stringify({ ...script, recordTo }) } },
      workRoot,
      ...(git === undefined ? {} : { git }),
      ...(turnTimeoutMs === undefined ? {} : { turnTimeoutMs }),
      timeouts: { initializeMs: 20_000, requestMs: 20_000 },
    }),
  }
}

it('passes a text task from the final assistant message and reports token cost', async () => {
  const { evaluator: sut } = await evaluator({ text: '{"status":"ok"}' })
  const result = await sut.evaluate(textTask, driver, request, authority())
  expect(result.verification.status).toBe('pass')
  expect(result.cost).toEqual({ unit: 'tokens', total: 18, modelCalls: 1, complete: false })
  expect(result.usage).toEqual({ inputTokens: 13, outputTokens: 5 })
  expect(result.closure?.lastGeneration.finishReason).toBe(null)
})

it('records the final stop after a tool-call generation', async () => {
  const { evaluator: sut } = await evaluator({ toolStep: true, generationFinish: 'stop', text: '{"status":"ok"}' })
  const result = await sut.evaluate(textTask, driver, request, authority())
  expect(result.verification.status).toBe('pass')
  expect(result.metering?.attempts.map(attempt => attempt.finishReason)).toEqual(['tool-calls', 'stop'])
  expect(result.closure).toEqual({
    lastGeneration: { finishReason: 'stop', requestedTools: false, requestedToolCount: 0 },
    turnEnd: { reason: 'completed', status: null },
    artifactMessageIndex: 1, laterAssistantMessageOrGeneration: false,
  })
})

it('records a stop with prose as the verified artifact', async () => {
  const prose = 'Continuing verification. Next batch is pending.'
  const { evaluator: sut } = await evaluator({ generationFinish: 'stop', text: prose })
  const result = await sut.evaluate(textTask, driver, request, authority(), {
    onArtifact: artifact => expect(artifact.text).toBe(prose),
  })
  expect(result.verification.status).toBe('error')
  expect(result.closure).toEqual({
    lastGeneration: { finishReason: 'stop', requestedTools: false, requestedToolCount: 0 },
    turnEnd: { reason: 'completed', status: null },
    artifactMessageIndex: 0, laterAssistantMessageOrGeneration: false,
  })
})

it('records a generation after the selected artifact when it settled without a message', async () => {
  const { evaluator: sut } = await evaluator({ generationFinish: 'stop', text: '{"status":"ok"}', laterAttempt: true })
  const result = await sut.evaluate(textTask, driver, request, authority())
  expect(result.verification.status).toBe('pass')
  expect(result.closure).toEqual({
    lastGeneration: { finishReason: 'error', requestedTools: true, requestedToolCount: 2 },
    turnEnd: { reason: 'completed', status: null },
    artifactMessageIndex: 0, laterAssistantMessageOrGeneration: true,
  })
})

it('records a turn end even when no assistant generation settled', async () => {
  const { evaluator: sut } = await evaluator({ noAnswer: true })
  const result = await sut.evaluate(textTask, driver, request, authority())
  expect(result.closure).toEqual({
    lastGeneration: { finishReason: null, requestedTools: null, requestedToolCount: null },
    turnEnd: { reason: 'completed', status: null },
    artifactMessageIndex: null, laterAssistantMessageOrGeneration: null,
  })
})

it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('retains SDK usage when removing the owned workspace fails', async () => {
  const { evaluator: sut, workRoot } = await evaluator({ text: '{"status":"ok"}' })
  try {
    const error = await sut.evaluate(textTask, driver, request, authority(), {
      onArtifact() { chmodSync(workRoot, 0o500) },
    }).catch((failure: unknown) => failure)
    expect(error).toBeInstanceOf(DshSdkEvaluationError)
    if (!(error instanceof DshSdkEvaluationError)) throw new Error('Expected a metered cleanup failure')
    expect(error.cost).toEqual({ unit: 'tokens', total: 18, modelCalls: 1, complete: false })
    expect(error.cause).toBeInstanceOf(AggregateError)
  } finally {
    await chmod(workRoot, 0o700)
  }
})

it('verifies files the agent wrote, ignores untouched fixtures and removes the workspace', async () => {
  const task = fileTask
  const expected = (task.manifest.verifier as { expected: Record<string, { text: string }> }).expected
  const files = Object.fromEntries(Object.entries(expected).map(([path, spec]) => [path, spec.text]))
  const { evaluator: sut, workRoot } = await evaluator({ text: 'done', files })
  expect((await sut.evaluate(task, driver, request, authority())).verification.status).toBe('pass')
  expect((await readdir(workRoot)).filter(name => name.startsWith('eval-'))).toEqual([])
  const { evaluator: idle } = await evaluator({ text: 'done' })
  expect((await idle.evaluate(task, driver, request, authority())).verification.status).toBe('fail')
})

it('fails a correct output when a fixture was deleted and excludes Harness-private directories', async () => {
  const { evaluator: sut } = await evaluator({
    deleteFixtures: ['starter.txt'], meteredAttempt: true,
    files: { 'alpha.txt': 'alpha', 'beta.txt': 'beta', '.dsh-home/private.txt': 'ignored', '.dsh/private.txt': 'ignored' },
  })
  const result = await sut.evaluate(fileTask, driver, request, authority(), {
    onArtifact: artifact => {
      expect(artifact.deletedFiles).toEqual(['starter.txt'])
      expect(Object.keys(artifact.files ?? {}).sort()).toEqual(['alpha.txt', 'beta.txt'])
    },
  })
  expect(result.verification.status).toBe('fail')
  expect(result.verification.checks.find(item => item.id === 'file.deleted:starter.txt')?.status).toBe('fail')
  expect(result.cost).toEqual({ unit: 'tokens', total: 32, modelCalls: 2, complete: false })
  expect(result.metering?.attempts.map(attempt => attempt.cacheReadTokens)).toEqual([2, 2])
})

const gitExecutable = process.env.ALAIRA_EVAL_GIT
it.skipIf(!gitExecutable)('captures a valid Git modification and refuses to mask a fixture removal', async () => {
  const git = new GitSnapshotter(gitExecutable!)
  const { verifier } = gitTask.manifest
  if (verifier.kind !== 'git-snapshot') throw new Error('expected a Git verifier')
  const nativeTask = { ...gitTask, manifest: { ...gitTask.manifest, verifier: { ...verifier, status: ' M tracked.txt\n' } } }
  const { evaluator: valid } = await evaluator({ files: { 'tracked.txt': 'after' } }, undefined, git)
  const result = await valid.evaluate(nativeTask, driver, request, authority(), {
    onArtifact(artifact) {
      expect(artifact.git?.status).toBe(' M tracked.txt\n')
      expect(artifact.git?.diff).toContain('+after')
    },
  })
  expect(result.verification.status).toBe('pass')

  const { evaluator: deleted, workRoot } = await evaluator({ deleteFixtures: ['tracked.txt'] }, undefined, git)
  let captures = 0
  const error = await deleted.evaluate(gitTask, driver, request, authority(), {
    onArtifact() { captures++ },
  }).then(() => undefined, (value: unknown) => value)
  expect(error).toBeInstanceOf(DshSdkEvaluationError)
  expect((error as DshSdkEvaluationError).message).toBe('dsh-sdk: git-snapshot removed a fixture')
  expect((error as DshSdkEvaluationError).cost.total).toBe(18)
  expect((error as DshSdkEvaluationError).metering?.attempts[0]?.cacheReadTokens).toBe(2)
  expect(captures).toBe(0)
  expect((await readdir(workRoot)).filter(name => name.startsWith('eval-'))).toEqual([])
})

it('launches the sdk profile with an isolated home, the route and candidate patches in order', async () => {
  const { evaluator: sut, recordTo, workRoot } = await evaluator({ text: 'OK' })
  const patch = join(workRoot, 'candidate.cordis.patch.yml')
  await sut.evaluate(textTask, driver, request, authority(), { patches: [patch] })
  const launch = JSON.parse(await readFile(recordTo, 'utf8')) as { argv: string[], home: string, initialize: Record<string, unknown> }
  expect(launch.argv).toEqual(['--profile', 'sdk', '--patch', patch])
  expect(launch.home.startsWith(workRoot)).toBe(true)
  expect(launch.initialize).toMatchObject({ provider: 'local', model: 'fixture-model', maxTokens: 128 })
})

it('marks cost incomplete when the runtime reports no usage', async () => {
  const { evaluator: sut } = await evaluator({ text: 'OK', usage: false })
  const result = await sut.evaluate(textTask, driver, request, authority())
  expect(result.cost).toMatchObject({ total: 0, modelCalls: 1, complete: false })
})

it('ignores events before the prompt receipt', async () => {
  const { evaluator: sut } = await evaluator({ text: '{"status":"ok"}', preReceipt: true })
  const result = await sut.evaluate(textTask, driver, request, authority())
  expect(result.cost).toEqual({ unit: 'tokens', total: 18, modelCalls: 1, complete: false })
})

it.each([
  ['an unsuccessful terminal reason', { finishReason: 'error' }, undefined],
  ['missing terminal reason', { missingEnd: true }, undefined],
  ['timeout after usage was received', { hangAfterUsage: true }, 1_500],
] as const)('keeps observed usage as incomplete on %s', async ([, script, timeout]) => {
  const { evaluator: sut } = await evaluator(script, timeout)
  const error = await sut.evaluate(textTask, driver, request, authority()).then(() => undefined, (value: unknown) => value)
  expect(error).toBeInstanceOf(DshSdkEvaluationError)
  expect((error as DshSdkEvaluationError).cost).toEqual({ unit: 'tokens', total: 18, modelCalls: 1, complete: false })
  expect((error as DshSdkEvaluationError).metering?.attempts[0]?.cacheReadTokens).toBe(2)
  expect((error as DshSdkEvaluationError).closure?.turnEnd.reason).toBe(
    'hangAfterUsage' in script ? undefined : 'finishReason' in script ? 'error' : null,
  )
})

it('rejects a seed that the SDK cannot enforce', async () => {
  const { evaluator: sut } = await evaluator({})
  const error = await sut.evaluate(textTask, driver, { ...request, seed: 7 }, authority()).then(() => undefined, (value: unknown) => value)
  expect(error).toBeInstanceOf(Error)
})

it.each([
  ['a rejected model route', {}, { ...request, model: 'missing-model' }, undefined],
  ['a runtime crash mid-turn', { crashOnPrompt: true }, request, undefined],
  ['a prompt request that never acknowledges', { stallPrompt: true }, request, 400],
  ['a turn that never finishes', { hang: true }, request, 400],
] as const)('fails closed with a cost-bearing error on %s', async ([, script, route, timeout]) => {
  const { evaluator: sut, workRoot } = await evaluator(script, timeout)
  const error = await sut.evaluate(textTask, driver, route, authority()).then(() => undefined, (value: unknown) => value)
  expect(error).toBeInstanceOf(DshSdkEvaluationError)
  expect((error as DshSdkEvaluationError).cost.complete).toBe(false)
  expect((await readdir(workRoot)).filter(name => name.startsWith('eval-'))).toEqual([])
})

it('reports git tasks unsupported without a snapshotter and changes fingerprint with the launch', async () => {
  const git = gitTask
  const { evaluator: sut } = await evaluator({ text: 'OK' })
  expect((await sut.evaluate(git, driver, request, authority())).verification.status).toBe('unsupported')
  const { evaluator: other } = await evaluator({ text: 'different launch' })
  expect(sut.fingerprint()).toBe(other.fingerprint())
  const patched = new DshSdkTaskEvaluator({ launch: { nodePath: process.execPath, dshBin: fake, patches: [fake] }, workRoot: tmpdir() })
  expect(patched.fingerprint()).not.toBe(sut.fingerprint())
})

it('captures a private copy once before verifying it', async () => {
  const { evaluator: sut } = await evaluator({ text: '{"status":"ok"}' })
  let captures = 0
  const result = await sut.evaluate(textTask, driver, request, authority(), {
    onArtifact(artifact) {
      captures++
      expect(artifact).toEqual({ text: '{"status":"ok"}' })
      const writable = artifact as { text: string }
      writable.text = 'changed by the callback'
    },
  })
  expect(captures).toBe(1)
  expect(result.verification.status).toBe('pass')
})

it('keeps observed cost and cleans its workspace when artifact handling throws', async () => {
  const { evaluator: sut, workRoot } = await evaluator({ text: '{"status":"ok"}' })
  const error = await sut.evaluate(textTask, driver, request, authority(), {
    onArtifact() { throw new Error('artifact destination unavailable') },
  }).then(() => undefined, (value: unknown) => value)
  expect(error).toBeInstanceOf(DshSdkEvaluationError)
  expect((error as DshSdkEvaluationError).cost.total).toBe(18)
  expect((await readdir(workRoot)).filter(name => name.startsWith('eval-'))).toEqual([])
})

it('does not capture an artifact when the model turn crashes', async () => {
  const { evaluator: sut } = await evaluator({ crashOnPrompt: true })
  let captures = 0
  const error = await sut.evaluate(textTask, driver, request, authority(), {
    onArtifact() { captures++ },
  }).then(() => undefined, (value: unknown) => value)
  expect(captures).toBe(0)
  expect(error).toBeInstanceOf(DshSdkEvaluationError)
})


it('reads only a strict, content-free audit for the completed SDK session', async () => {
  const valid = { state: 'complete', violations: 1 }
  const incomplete = { state: 'incomplete', violations: 0 }
  for (const audit of [valid, incomplete, { state: 'complete', violations: -1 }, { ...valid, detail: 'unexpected' }]) {
    const cwd = await mkdtemp(join(tmpdir(), 'alaira-sdk-audit-wire-'))
    try {
      const runtime = await DshSdkRuntime.start({
        nodePath: process.execPath, dshBin: fake, dshHome: cwd,
        env: { ...process.env, FAKE_DSH_SCRIPT: JSON.stringify({ text: 'fixture', audit }) },
      }, cwd, request)
      try {
        const signal = AbortSignal.timeout(5000)
        await expect(runtime.readEvaluationAudit('unrelated', signal)).rejects.toThrow('no completed evaluation')
        const turn = await runtime.prompt('fixture', signal)
        if (audit === valid || audit === incomplete) expect(await runtime.readEvaluationAudit(turn.sessionId, signal)).toEqual(audit)
        else await expect(runtime.readEvaluationAudit(turn.sessionId, signal)).rejects.toThrow('invalid evaluation audit response')
      } finally {
        await runtime.close()
      }
    } finally {
      await rm(cwd, { recursive: true, force: true })
    }
  }
})

it('does not return a passing classification after the artifact observer revokes authority', async () => {
  const { evaluator: sut, workRoot } = await evaluator({ text: '{"status":"ok"}' })
  let live = true
  const signal = new AbortController().signal
  const error = await sut.evaluate(textTask, driver, request, { signal, alive: () => live }, {
    onArtifact: () => { live = false },
  }).then(() => undefined, (value: unknown) => value)
  expect(error).toBeInstanceOf(DshSdkEvaluationError)
  expect((error as DshSdkEvaluationError).message).toMatch(/authority was revoked/)
  expect((error as DshSdkEvaluationError).cost.total).toBe(18)
  expect((await readdir(workRoot)).filter(name => name.startsWith('eval-'))).toEqual([])
})

it('discards a response at the exact RPC deadline even while the timer callback is not due', async () => {
  // The host handler advances only the injected clock before the next line of the same batch is processed.
  let tick = 10
  let clockAdvanced = false
  const childProgram = `
    require('node:readline').createInterface({input: process.stdin}).on('line', line => {
      const m = JSON.parse(line)
      if (m.method === 'shutdown') { process.exit(0); return }
      if (!m.method) return
      process.stdout.write(JSON.stringify({id:'clock', method:'advance'})+'\\n'+
        JSON.stringify({id:m.id, result:'late'})+'\\n')
    })
  `
  const rpc = new RpcProcess({
    command: process.execPath, args: ['-e', childProgram], env: {},
    monotonicNow: () => tick,
    onRequest: async () => { tick = 60010; clockAdvanced = true; return {} },
  })
  try {
    const error = await rpc.request('probe', {}, 60_000).then(() => undefined, (value: unknown) => value)
    expect(clockAdvanced).toBe(true)
    expect(error).toBeInstanceOf(RpcTransportError)
    expect((error as Error).message).toMatch(/timed out after 60000ms/)
  } finally {
    await rpc.close(100)
  }
})

it('preserves every admitted notification in wire order across queue compaction', async () => {
  const childProgram = `
    require('node:readline').createInterface({input: process.stdin}).on('line', line => {
      const m = JSON.parse(line)
      if (m.method === 'shutdown') { process.exit(0); return }
      const rows = Array.from({length: 4096}, (_,i) => JSON.stringify({method:'fixture/tick', params:i}))
      process.stdout.write(rows.join('\\n')+'\\n'+JSON.stringify({id:m.id, result:'ready'})+'\\n')
    })
  `
  const rpc = new RpcProcess({ command: process.execPath, args: ['-e', childProgram], env: {} })
  try {
    expect(await rpc.request('probe', {}, 10_000)).toBe('ready')
    const signal = AbortSignal.timeout(10_000)
    for (let i=0; i<4096; i++) expect((await rpc.next(signal)).params).toBe(i)
  } finally {
    await rpc.close(100)
  }
})
