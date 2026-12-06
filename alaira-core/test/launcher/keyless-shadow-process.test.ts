import assert from 'node:assert/strict'
import { fork, spawnSync } from 'node:child_process'
import { generateKeyPairSync, sign } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { hostApprovalBytes } from './keyless-shadow-host-approval.ts'
import { fixtureWiring } from './keyless-shadow-process-wiring.ts'

const entry = fileURLToPath(new URL('./keyless-shadow-process-fixture.ts', import.meta.url))
const execArgv = ['--experimental-transform-types', '--no-warnings']
const probe = fixtureWiring(() => { throw new Error('supervisor fixture must never run tasks') })
const host = generateKeyPairSync('ed25519')
const other = generateKeyPairSync('ed25519')

async function start(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'alaira-keyless-signed-process-'))
  const child = fork(entry, [], { cwd, execArgv, env: {}, stdio: ['pipe', 'pipe', 'pipe', 'ipc'] })
  t.after(() => { child.kill(); rmSync(cwd, { recursive: true, force: true }) })
  let dispatches = 0
  let output = ''
  let error = ''
  child.stdout!.setEncoding('utf8').on('data', value => { output += value })
  child.stderr!.setEncoding('utf8').on('data', value => { error += value })
  const exit = Promise.all([once(child, 'exit'), once(child.stdout!, 'end'), once(child.stderr!, 'end')]).then(([status]) => status)
  const challenge = new Promise<string>((resolve, reject) => {
    child.on('message', value => {
      if (typeof value !== 'object' || value === null || !('state' in value)) return
      if (value.state === 'dispatch') dispatches++
      if (value.state === 'challenge' && 'value' in value && typeof value.value === 'string') resolve(value.value)
    })
    exit.then(([code]) => reject(new Error('child closed before challenge: ' + code + ' ' + error)), reject)
  })
  const scope = { planDigest: probe.planDigest, maxExecutions: 6, expiresAt: Date.now() + 30_000 }
  child.send({ key: host.publicKey.export({ type: 'spki', format: 'der' }).toString('hex'), expiresAt: scope.expiresAt })
  return { child, cwd, stats: () => ({ dispatches, output, error }), exit, scope, challenge: await challenge }
}

test('trusted supervisor signs a separate child challenge; no profile or promotion is written', async t => {
  const run = await start(t)
  run.child.stdin!.end(sign(null, hostApprovalBytes(run.challenge, probe.identity, run.scope), host.privateKey).toString('hex'))
  assert.equal((await run.exit)[0], 0)
  const { dispatches, error, output } = run.stats()
  assert.equal(error, '')
  assert.equal(dispatches, 6)
  const result = JSON.parse(output)
  assert.equal(result.promoted, false)
  assert.equal(result.policyAudit, 'complete')
  assert.equal(result.tasks, dispatches)
  assert.deepEqual(readdirSync(run.cwd), [])
})

test('wrong key, an earlier process signature, and a stdin-supplied trust anchor dispatch nothing', async t => {
  const earlier = await start(t)
  const stale = sign(null, hostApprovalBytes(earlier.challenge, probe.identity, earlier.scope), host.privateKey).toString('hex')
  earlier.child.stdin!.end('')
  assert.equal((await earlier.exit)[0], 1)
  for (const attack of ['wrong-key', 'stale', 'new-anchor'] as const) {
    const run = await start(t)
    const wrong = sign(null, hostApprovalBytes(run.challenge, probe.identity, run.scope), other.privateKey).toString('hex')
    const replacement = JSON.stringify({ key: other.publicKey.export({ type: 'spki', format: 'der' }).toString('hex'), signature: wrong })
    run.child.stdin!.end(attack === 'stale' ? stale : attack === 'wrong-key' ? wrong : replacement)
    assert.equal((await run.exit)[0], 1)
    assert.deepEqual(run.stats(), { dispatches: 0, output: '', error: 'keyless shadow fixture refused\n' })
  }
})

test('standalone invocation cannot select an authority from argv or environment', () => {
  const result = spawnSync(process.execPath, [...execArgv, entry, '--trusted-key=caller'], {
    input: 'a'.repeat(128), encoding: 'utf8', env: { ALAIRA_SHADOW_KEY: 'caller' }, timeout: 5_000,
  })
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.equal(result.stderr, 'keyless shadow fixture refused\n')
})

test('losing the supervisor after dispatch cannot report a successful campaign', async t => {
  const run = await start(t)
  run.child.on('message', value => {
    if (value && typeof value === 'object' && 'state' in value && value.state === 'dispatch' && run.child.connected) run.child.disconnect()
  })
  run.child.stdin!.end(sign(null, hostApprovalBytes(run.challenge, probe.identity, run.scope), host.privateKey).toString('hex'))
  assert.equal((await run.exit)[0], 1)
  assert.deepEqual(run.stats(), { dispatches: 1, output: '', error: 'keyless shadow fixture refused\n' })
  assert.deepEqual(readdirSync(run.cwd), [])
})
