import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { DockerEvaluationSession } from '../../src/tasks/isolation.ts'
import { RpcProcess } from '../../src/hosts/dsh-sdk/jsonrpc.ts'
import { DshSdkRuntime } from '../../src/hosts/dsh-sdk/runtime.ts'
import { modelFixtureLease, modelFixtureMethod } from './private-model-keyless-fixture.ts'

const request = { ordinal: 1 }
const denied = /keyless model fixture unavailable/

test('requires owner lifetime and a fixed request shape; only one dispatch', async () => {
  const lease = modelFixtureLease(async () => 'fixture')
  await assert.rejects(lease.receive(modelFixtureMethod, request), denied)
  lease.arm(new AbortController().signal)
  for (const params of [null, [1], { ordinal: 2 }, { model: 'fixture', ordinal: 1 }]) {
    await assert.rejects(lease.receive(modelFixtureMethod, params), denied)
  }
  await assert.rejects(lease.receive('other', request), denied)
  assert.equal(lease.dispatches(), 0)
  assert.deepEqual(await lease.receive(modelFixtureMethod, request), { text: 'fixture' })
  await assert.rejects(lease.receive(modelFixtureMethod, request), denied)
  assert.equal(lease.dispatches(), 1)
  lease.revoke()
})

test('rejects concurrent duplicates and a late result; does not affect another owner', async () => {
  const owner = new AbortController()
  const unrelated = new AbortController()
  const pending = Promise.withResolvers<string>()
  const a = modelFixtureLease(signal => {
    assert.equal(signal.aborted, false)
    return pending.promise
  })
  const b = modelFixtureLease(async () => 'other fixture')
  a.arm(owner.signal)
  b.arm(unrelated.signal)
  const outcome = a.receive(modelFixtureMethod, request)
  await assert.rejects(a.receive(modelFixtureMethod, request), denied)
  owner.abort()
  pending.resolve('must not be accepted')
  await assert.rejects(outcome, denied)
  assert.equal(a.dispatches(), 1)
  assert.deepEqual(await b.receive(modelFixtureMethod, request), { text: 'other fixture' })
  b.revoke()
})

test('a provider error does not leak or reopen the dispatch budget', async () => {
  const lease = modelFixtureLease(async () => { throw new Error('provider internals') })
  lease.arm(new AbortController().signal)
  await assert.rejects(lease.receive(modelFixtureMethod, request), { message: 'keyless model fixture unavailable' })
  await assert.rejects(lease.receive(modelFixtureMethod, request), denied)
  assert.equal(lease.dispatches(), 1)
  lease.revoke()
})

/** Only names of public dependencies and fixture image paths, never provider/session text. */
function missingFixtureDependency(message: string): string {
  const module = message.match(/Cannot find (?:package|module) ['"]([^'"\r\n]+)['"]/i)?.[1]
  if (module && /^@deepseek-ai\/dsh-[a-z0-9-]{1,80}$/.test(module)) return 'module:' + module
  const path = module ?? message.match(/ENOENT[^'\r\n]+['"]([^'"\r\n]+)['"]/i)?.[1]
  if (path && /^\/opt\/alaira\/dsh\/(?:apps|packages|vendor|native|node_modules)\/[A-Za-z0-9@_./-]{1,280}$/.test(path)) {
    return 'image:' + path.slice('/opt/alaira/dsh/'.length)
  }
  const command = message.match(/\bspawn (git|rg|bash|sh|node|env|python3) ENOENT\b/i)?.[1]
  if (command) return 'executable:' + command
  if (/node-addon-require-builtin/i.test(message)) return 'native:require-builtin'
  if (/\b(?:ripgrep|rg binary)\b/i.test(message)) return 'executable:rg'
  if (/ENOENT/i.test(message)) return 'file-not-found'
  if (/Cannot find (?:package|module)/i.test(message)) return 'module-not-found'
  if (/not found/i.test(message)) return 'named-resource-not-found'
  return 'dependency-other'
}

test('fixture dependency diagnostics do not include session paths or provider text', () => {
  assert.equal(missingFixtureDependency("Cannot find package '@deepseek-ai/dsh-example'"), 'module:@deepseek-ai/dsh-example')
  assert.equal(missingFixtureDependency("ENOENT: no such file or directory, open '/tmp/session-123.private'"), 'file-not-found')
  assert.equal(missingFixtureDependency("Cannot find module 'synthetic private response'"), 'module-not-found')
  assert.equal(missingFixtureDependency('spawn rg ENOENT'), 'executable:rg')
})

// Report only diagnostic categories, never SDK event content.
class FixtureRpc extends RpcProcess {
  failureClass = 'unreported'

  override async next(signal: AbortSignal) {
    const notification = await super.next(signal)
    const params = notification.params as { event?: { type?: string; data?: { reason?: { error?: { code?: unknown; message?: unknown } } } } } | undefined
    const failure = notification.method === 'session.event' && params?.event?.type === 'turn/end'
      ? params.event.data?.reason?.error : undefined
    if (failure) {
      const message = typeof failure.message === 'string' ? failure.message : ''
      const category = /ENOSPC|database or disk is full/i.test(message) ? 'space'
        : /EACCES|EPERM|EROFS|read.only|permission denied/i.test(message) ? 'permissions'
        : /SQLITE|sqlite|database/i.test(message) ? 'database'
        : /keyless model fixture unavailable|Invalid keyless fixture/i.test(message) ? 'fixture-contract'
        : /could not connect|transport|IPC|network|EAI_AGAIN/i.test(message) ? 'transport'
        : /no adapter|model.*route/i.test(message) ? 'model-route'
        : /module|not found|ENOENT/i.test(message) ? 'dependency'
        : /not a function|undefined|null/i.test(message) ? 'runtime-shape' : 'other'
      const code = typeof failure.code === 'string' && /^(UNKNOWN|TRANSPORT|AUTH|RATE_LIMIT|TIMEOUT|CONTEXT_LENGTH|INVALID_REQUEST)$/.test(failure.code)
        ? failure.code : 'OTHER'
      this.failureClass = code + '/' + (category === 'dependency' ? category + '/' + missingFixtureDependency(message) : category)
    }
    return notification
  }
}

const executable = process.env.ALAIRA_EVAL_DOCKER
const image = process.env.ALAIRA_PRIVATE_MODEL_FIXTURE_IMAGE
const artifacts = ['/opt/alaira/dsh/bin.mjs', '/opt/alaira/dsh/private-model-fixture.patch.yml', '/opt/alaira/dsh/audit.patch.yml'] as const
test('runs two assigned keyless model fixtures through real pinned audited SDK images',
  { skip: !(executable && image), timeout: 240_000 }, async () => {
    assert.match(image!, /^sha256:[a-f0-9]{64}$/)
    const results = await Promise.allSettled([randomUUID(), randomUUID()].map(async marker => {
      const signal = AbortSignal.timeout(120_000)
      const lease = modelFixtureLease(async () => marker)
      const session = await DockerEvaluationSession.open({ executable: executable!, image: image! }, {}, signal)
      let runtime: DshSdkRuntime | undefined
      let completed = false
      try {
        for (const file of artifacts) {
          const resolved = await session.exec(`test -f ${file} && readlink -f ${file}\n`, signal, 10_000)
          assert.equal(resolved.status, 'completed')
          assert.equal(resolved.stdout.trim(), file)
        }
        const spec = session.sdkStdioProcess('/usr/local/bin/node', [
          artifacts[0], '--profile', 'sdk', '--patch', artifacts[1], '--patch', artifacts[2],
        ])
        const rpc = new FixtureRpc({ ...spec, onRequest: lease.receive })
        runtime = await DshSdkRuntime.connect(rpc, '/work',
          { provider: 'alaira-keyless-fixture', model: 'fixture', maxTokens: 128 }, { initializeMs: 90_000 }, signal)
        assert.equal(lease.dispatches(), 0)
        lease.arm(signal)
        const turn = await runtime.prompt('Return the synthetic model response.', signal).catch(() => {
          throw new Error('Audited SDK fixture failed: ' + rpc.failureClass + ', dispatches=' + lease.dispatches())
        })
        lease.revoke()
        assert.equal(turn.finishReason, 'completed')
        assert.equal(turn.finalResponse, marker)
        assert.equal(turn.modelCalls, 1)
        assert.equal(lease.dispatches(), 1)
        assert.deepEqual(await runtime.readEvaluationAudit(turn.sessionId, signal), { state: 'complete', violations: 0 })
        completed = true
      } finally {
        lease.revoke()
        try { await runtime?.close(completed) } finally {
          assert.equal((await session.close()).cleanupConfirmed, true)
        }
      }
    }))
    const failures = results.filter(result => result.status === 'rejected')
    if (failures.length) throw new AggregateError(failures.map(result => result.reason), 'Fixture matrix failed')
  },
)
