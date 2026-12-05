import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openIsolatedEvaluationOverlays } from '../../../alaira-core/src/userland/evaluation-overlays.ts'
import { computeProfileDigest } from '../../../alaira-core/src/userland/profile-store.ts'

const prefix = '__ALAI_USERLAND_RESULT__:'
const manifestPath = 'userland/guards/probe/guard.json'
const handlerPath = 'userland/guards/probe/probe.mjs'
const result = (stdout, options = {}) => ({
  status: 'completed', exitCode: 0, cleanupConfirmed: true, stdout, ...options,
})

async function setup(t, isolatedResult, signal, manifest, strictLinuxGuards = true) {
  const workspace = await mkdtemp(join(tmpdir(), 'alaira-protected-guard-'))
  t.after(() => rm(workspace, { recursive: true, force: true }))
  await mkdir(join(workspace, 'userland/guards/probe'), { recursive: true })
  const inputs = {
    [manifestPath]: manifest ?? JSON.stringify({ version: 1, name: 'probe', hook: 'agent/pre-step', handler: 'probe.mjs' }),
    [handlerPath]: 'export const runGuard = () => ({ kind: "allow" })\n',
  }
  const artifacts = []
  for (const [path, text] of Object.entries(inputs)) {
    await writeFile(join(workspace, path), text)
    artifacts.push({ path, digest: createHash('sha256').update(text).digest('hex') })
  }
  const body = { version: 1, identity: { driverId: 'guard-test', modelId: 'fixture' }, revision: 1, artifacts, context: {} }
  const calls = []
  const overlay = await openIsolatedEvaluationOverlays({
    workspaceRoot: workspace,
    policyClasses: {},
    strictLinuxGuards,
    profile: { ...body, digest: computeProfileDigest(body) },
    signal,
    executor: async input => {
      calls.push(input)
      return typeof isolatedResult === 'function' ? isolatedResult(input) : isolatedResult
    },
  })
  t.after(() => overlay.dispose())
  return { workspace, calls, run: () => overlay.assertPreStep() }
}

test('protected pre-step route proceeds on explicit structured allow', async t => {
  const fixture = await setup(t, result(prefix + '{"kind":"allow"}\n'))
  await fixture.run()
  assert.equal(fixture.calls.length, 1)
  assert.equal(fixture.calls[0].kind, 'guard')
  assert.equal(fixture.calls[0].timeoutMs, 8_000)
})

for (const [name, response, reason] of [
  ['deny', result(prefix + '{"kind":"deny","reason":"denied-by-fixture"}\n'), /denied-by-fixture/],
  ['invalid JSON', result(prefix + '{\n'), /invalid JSON/],
  ['unknown decision', result(prefix + '{"kind":"oops"}\n'), /invalid decision/],
  ['null decision', result(prefix + 'null\n'), /invalid decision/],
  ['deny without reason', result(prefix + '{"kind":"deny"}\n'), /invalid decision/],
  ['allow with unexpected fields', result(prefix + '{"kind":"allow","reason":"unexpected"}\n'), /invalid decision/],
  ['unframed allow after zero exit', result(prefix + '{"kind":"allow"}'), /no unique, complete decision record/],
  ['multiple result records', result(prefix + '{"kind":"deny","reason":"blocked"}\n' + prefix + '{"kind":"allow"}\n'), /no unique, complete decision record/],
  ['failed executor with partial allow', result(prefix + '{"kind":"allow"}', { status: 'failed', exitCode: 1 }), /execution failed/],
  ['missing cleanup with partial allow', result(prefix + '{"kind":"allow"}', { cleanupConfirmed: false }), /cleanup unconfirmed/],
  ['cancelled executor with partial allow', result(prefix + '{"kind":"allow"}', { status: 'cancelled', exitCode: null }), /execution cancelled/],
]) {
  test('protected pre-step route rejects ' + name, async t => {
    const fixture = await setup(t, response)
    await assert.rejects(fixture.run(), reason)
  })
}

test('protected pre-step validates profile hashes before invoking the executor', async t => {
  const fixture = await setup(t, result(prefix + '{"kind":"allow"}\n'))
  await writeFile(join(fixture.workspace, handlerPath), 'mutated fixture\n')
  await assert.rejects(fixture.run(), /profile artifact digest mismatch/)
  assert.equal(fixture.calls.length, 0)
})

test('protected pre-step waits for owned cancellation and rejects a late allow', async t => {
  const controller = new AbortController()
  const entered = Promise.withResolvers()
  const cleaned = Promise.withResolvers()
  const fixture = await setup(t, async ({ signal }) => {
    const stopped = new Promise(resolve => {
      if (signal.aborted) resolve()
      else signal.addEventListener('abort', resolve, { once: true })
    })
    entered.resolve()
    await stopped
    await cleaned.promise
    return result(prefix + '{"kind":"allow"}\n')
  }, controller.signal)
  const checking = fixture.run()
  const rejected = assert.rejects(checking, /guard was cancelled/)
  await entered.promise
  controller.abort()
  cleaned.resolve()
  await rejected
})


test('protected pre-step rejects invalid input before admitting the executor', async t => {
  const malformed = await setup(t, result(''), undefined, '{')
  await assert.rejects(malformed.run(), SyntaxError)
  assert.equal(malformed.calls.length, 0)
  const wrongVersion = await setup(t, result(''), undefined, JSON.stringify({
    version: 2, name: 'probe', hook: 'agent/pre-step', handler: 'probe.mjs',
  }))
  await assert.rejects(wrongVersion.run(), /unsupported guard version/)
  assert.equal(wrongVersion.calls.length, 0)
})

test('protected pre-step waits for cleanup on its own deadline and rejects partial output', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const entered = Promise.withResolvers()
  const cleanup = Promise.withResolvers()
  const fixture = await setup(t, async ({ signal }) => {
    const stopped = new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
    entered.resolve()
    await stopped
    await cleanup.promise
    return result(prefix + '{"kind":"allow"}', { status: 'failed', exitCode: null })
  })
  let settled = false
  const rejection = assert.rejects(fixture.run().finally(() => { settled = true }), /guard exceeded 8000ms/)
  await entered.promise
  t.mock.timers.tick(8000)
  await Promise.resolve()
  assert.equal(settled, false)
  cleanup.resolve()
  await rejection
})


test('default guard protocol continues to accept abstention without Linux opt-in', async t => {
  const fixture = await setup(t, result(prefix + 'null\n'), undefined, undefined, false)
  await fixture.run()
  assert.equal(fixture.calls.length, 1)
})
