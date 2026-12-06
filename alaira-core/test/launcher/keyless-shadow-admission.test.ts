import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadTaskCatalog } from '../../src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../src/tasks/partitions.ts'
import type { TaskPolicyAudit } from '../../src/tasks/ports.ts'
import { ScriptedTaskEvaluator } from '../contracts/doubles.ts'
import { KEYLESS_SHADOW_REQUEST, runKeylessShadow } from './keyless-shadow-admission.ts'
import { campaignPlanDigest } from '../../src/tasks/campaign-evaluator.ts'
import { hostApprovalBytes, prepareHostShadow } from './keyless-shadow-host-approval.ts'

const catalog = loadTaskCatalog(fileURLToPath(new URL('../fixtures/launcher/catalog/', import.meta.url)))
const split = splitTaskCatalog(catalog, { seed: 'launcher-seed' })
const driver = { metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } } } as const

function setup(audit: TaskPolicyAudit | undefined, abortAtLast = false) {
  const scripted = new ScriptedTaskEvaluator({ label: 'keyless-shadow', respond: () => ({ text: '{"status":"ok"}' }) })
  const aborter = new AbortController()
  const authority = { signal: aborter.signal, alive: () => !aborter.signal.aborted }
  const calls: string[] = []
  const evaluator: Parameters<typeof runKeylessShadow>[2] = {
    fingerprint: () => scripted.fingerprint(),
    async evaluate(definition, d, request, auth) {
      assert.equal(request.provider, 'alaira-keyless-fixture')
      assert.equal(request.model, 'fixture')
      calls.push(definition.manifest.id)
      const result = await scripted.evaluate(definition, d, request, auth)
      if (abortAtLast && calls.length === split.heldIn.tasks.length + split.heldOut.tasks.length) aborter.abort()
      return { ...result, ...(audit === undefined ? {} : { policyAudit: audit }) }
    },
  }
  const approved = { image: 'sha256:' + 'a'.repeat(64), entry: '/opt/alaira/dsh/bin.mjs',
    patches: ['/opt/alaira/dsh/model.patch.yml', '/opt/alaira/dsh/audit.patch.yml'],
    policyDigest: 'b'.repeat(64), evaluatorDigest: scripted.fingerprint(), maxExecutions: 8 }
  const run = (approval: Parameters<typeof runKeylessShadow>[0], observed: Parameters<typeof runKeylessShadow>[1]) =>
    runKeylessShadow(approval, observed, evaluator, catalog, split, driver, authority)
  const prepare = (key: Parameters<typeof prepareHostShadow>[0], scope: Parameters<typeof prepareHostShadow>[2]) =>
    prepareHostShadow(key, approved, scope, evaluator, catalog, split, driver, authority)
  return { run, prepare, approved, calls, aborter }
}

test('missing or mismatched trust, overlay order or budget cannot dispatch', async () => {
  const { run, approved, calls } = setup({ state: 'complete', violations: 0 })
  await assert.rejects(run(undefined, approved), /no matching/)
  await assert.rejects(run(approved, { ...approved, image: 'latest' }), /no matching/)
  await assert.rejects(run(approved, { ...approved, patches: [...approved.patches].reverse() }), /no matching/)
  await assert.rejects(run(approved, { ...approved, policyDigest: 'c'.repeat(64) }), /no matching/)
  const wrongEvaluator = { ...approved, evaluatorDigest: 'd'.repeat(64) }
  await assert.rejects(run(wrongEvaluator, wrongEvaluator), /no matching/)
  const untrustedEntry = { ...approved, entry: '/opt/alaira/dsh/../other.mjs' }
  await assert.rejects(run(untrustedEntry, untrustedEntry), /no matching/)
  await assert.rejects(run({ ...approved, maxExecutions: 1 }, approved), /budget exceeded/)
  assert.deepEqual(calls, [])
})

test('only complete zero-violation receipts across both held partitions produce a shadow summary', async () => {
  const { run, approved, calls } = setup({ state: 'complete', violations: 0 })
  const result = await run(approved, approved)
  assert.equal(result.shadow, true)
  assert.equal(result.promoted, false)
  assert.equal(result.tasks, split.heldIn.tasks.length + split.heldOut.tasks.length)
  assert.equal(result.tasks, calls.length)
  assert.equal(result.heldInScore, 1)
  assert.equal(result.heldOutScore, 1)
  assert.equal('cost' in result, false)
  assert.equal('failureTraces' in result, false)
})

test('missing, partial and violating task receipts never produce a shadow summary', async () => {
  for (const audit of [undefined, { state: 'incomplete', violations: 0 }, { state: 'complete', violations: 1 }] as const) {
    const { run, approved, calls } = setup(audit)
    await assert.rejects(run(approved, approved), /complete clean audit/)
    assert.ok(calls.length > 0)
  }
})

test('revoking the controller on the final task prevents a successful shadow summary', async () => {
  const { run, approved, calls } = setup({ state: 'complete', violations: 0 }, true)
  await assert.rejects(run(approved, approved))
  assert.ok(calls.length > 0)
})

const testScope = () => ({
  planDigest: campaignPlanDigest(catalog.hash, split.splitsHash, 1, KEYLESS_SHADOW_REQUEST),
  maxExecutions: 8, expiresAt: Date.now() + 60_000,
})

test('only the configured host signer permits one shadow run for the current challenge', async () => {
  const { prepare, approved, calls } = setup({ state: 'complete', violations: 0 })
  const host = generateKeyPairSync('ed25519')
  const other = generateKeyPairSync('ed25519')
  const scope = testScope()
  const request = prepare(host.publicKey, scope)
  const bytes = () => hostApprovalBytes(request.challenge, approved, scope)
  const signature = sign(null, bytes(), host.privateKey).toString('hex')
  await assert.rejects(request.run(sign(null, bytes(), other.privateKey).toString('hex')), /invalid or consumed/)
  const second = prepare(host.publicKey, scope)
  await assert.rejects(second.run(signature), /invalid or consumed/)
  assert.deepEqual(calls, [])
  const outcomes = await Promise.allSettled([request.run(signature), request.run(signature)])
  assert.equal(outcomes[0]?.status, 'fulfilled')
  assert.equal(outcomes[1]?.status, 'rejected')
  assert.equal(calls.length, split.heldIn.tasks.length + split.heldOut.tasks.length)
})

test('signed approval binds ordered overlays, observed pins, plan, expiry and budget', async () => {
  const { prepare, approved, calls, aborter } = setup({ state: 'complete', violations: 0 })
  const host = generateKeyPairSync('ed25519')
  const scope = testScope()
  assert.throws(() => prepare(host.privateKey, scope), /trust anchor/)
  assert.throws(() => prepare(host.publicKey, { ...scope, expiresAt: Date.now() - 1 }), /run scope/)
  assert.throws(() => prepare(host.publicKey, { ...scope, planDigest: '0'.repeat(64) }), /run scope/)
  const request = prepare(host.publicKey, scope)
  for (const identity of [
    { ...approved, patches: [...approved.patches].reverse() },
    { ...approved, image: `sha256:${'0'.repeat(64)}` }, { ...approved, policyDigest: '0'.repeat(64) },
  ]) {
    await assert.rejects(request.run(sign(null, hostApprovalBytes(request.challenge, identity, scope), host.privateKey).toString('hex')), /invalid or consumed/)
  }
  for (const other of [{ ...scope, expiresAt: scope.expiresAt + 1 }, { ...scope, maxExecutions: 9 }]) {
    await assert.rejects(request.run(sign(null, hostApprovalBytes(request.challenge, approved, other), host.privateKey).toString('hex')), /invalid or consumed/)
  }
  aborter.abort()
  await assert.rejects(request.run(sign(null, hostApprovalBytes(request.challenge, approved, scope), host.privateKey).toString('hex')), /invalid or consumed/)
  assert.deepEqual(calls, [])
})
