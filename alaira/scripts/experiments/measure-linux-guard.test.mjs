import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { EvaluationRuns } from '../../../alaira-core/src/tasks/runs.ts'
import { createDockerUserlandExecutor } from '../../../alaira-core/src/tasks/userland-executor.ts'
import { checkLinuxGuardPrerequisites, measureLinuxGuard } from './measure-linux-guard.mjs'

const image = 'sha256:' + 'a'.repeat(64)

test('Linux benchmark refuses other platforms and invalid Docker configuration', async () => {
  await assert.rejects(checkLinuxGuardPrerequisites({ platform: 'win32' }), /Linux-only/)
  await assert.rejects(checkLinuxGuardPrerequisites({ platform: 'linux', executable: 'docker', image }), /absolute Docker executable/)
  await assert.rejects(checkLinuxGuardPrerequisites({
    platform: 'linux', executable: '/missing/docker', image: 'node:latest',
  }), /immutable local sha256 image ID/)
  await assert.rejects(measureLinuxGuard({ iterations: 0 }), /Iterations/)
})

test('Linux benchmark refuses a missing or non-executable Docker binary before invoking code', async t => {
  const owned = await mkdtemp(join(tmpdir(), 'alaira-guard-preflight-'))
  t.after(() => rm(owned, { recursive: true, force: true }))
  const executable = join(owned, 'docker')
  await assert.rejects(checkLinuxGuardPrerequisites({ platform: 'linux', executable, image }), /not an executable file/)
  await writeFile(executable, 'not an executable', { mode: 0o600 })
  await assert.rejects(checkLinuxGuardPrerequisites({ platform: 'linux', executable, image }), /not an executable file/)
})

test('production adapter records the exact script hash and preserves runner quarantine without fallback (runner double)', async t => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-guard-admission-'))
  const path = join(root, 'runs.sqlite')
  const runs = new EvaluationRuns(path)
  t.after(async () => {
    runs.close()
    await rm(root, { recursive: true, force: true })
  })
  const script = 'fixture'
  const controller = new AbortController()
  const output = {
    status: 'quarantined', stdout: 'partial', exitCode: null,
    cleanupConfirmed: false, container: null, interruption: 'deadline',
  }
  let called = 0
  const execute = createDockerUserlandExecutor(() => runs, {
    run: async (scriptReceived, signal, timeoutMs) => {
      called++
      assert.equal(scriptReceived, script)
      assert.equal(signal, controller.signal)
      assert.equal(timeoutMs, 8000)
      return output
    },
  }, controller.signal)
  const request = { kind: 'guard', script, timeoutMs: 8000 }
  assert.deepEqual(await execute(request), output)
  const db = new DatabaseSync(path, { readOnly: true })
  let first
  try {
    first = runs.get(db.prepare('SELECT id FROM runs').get().id)
  } finally {
    db.close()
  }
  assert.equal(first.task, 'alaira-userland-guard@1')
  assert.equal(first.scriptHash, createHash('sha256').update(script).digest('hex'))
  assert.equal(first.state, 'quarantined')
  assert.equal(first.cleanupConfirmed, false)
  assert.equal(await execute(request).then(value => value.status), 'unsupported')
  assert.equal(called, 1)
})
