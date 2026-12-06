import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadTaskCatalog } from '../../src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../src/tasks/partitions.ts'
import type { TaskPolicyAudit } from '../../src/tasks/ports.ts'
import { ScriptedTaskEvaluator } from '../contracts/doubles.ts'
import { runKeylessShadow } from './keyless-shadow-admission.ts'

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
  return { run, approved, calls }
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
