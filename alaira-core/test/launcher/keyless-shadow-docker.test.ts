import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { DockerEvaluationSession } from '../../src/tasks/isolation.ts'
import { RpcProcess } from '../../src/hosts/dsh-sdk/jsonrpc.ts'
import { DshSdkRuntime } from '../../src/hosts/dsh-sdk/runtime.ts'
import { hashValue } from '../../src/tasks/canonical.ts'
import { loadTaskCatalog } from '../../src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../src/tasks/partitions.ts'
import { evaluateTaskInVerifierChild } from '../../src/tasks/verifier-child-runner.ts'
import { modelFixtureLease } from '../hosts/private-model-keyless-fixture.ts'
import { KEYLESS_SHADOW_REQUEST, type runKeylessShadow } from './keyless-shadow-admission.ts'
import { campaignPlanDigest } from '../../src/tasks/campaign-evaluator.ts'
import { hostApprovalBytes, prepareHostShadow } from './keyless-shadow-host-approval.ts'

const executable = process.env.ALAIRA_EVAL_DOCKER
const image = process.env.ALAIRA_PRIVATE_MODEL_FIXTURE_IMAGE
const stagedPolicyDigest = process.env.ALAIRA_PRIVATE_MODEL_FIXTURE_POLICY_DIGEST

test('a keyless shadow campaign earns scoped receipts from the pinned SDK and never promotes',
  { skip: !(executable && image), timeout: 180_000 }, async () => {
    assert.match(image!, /^sha256:[a-f0-9]{64}$/)
    assert.match(stagedPolicyDigest ?? '', /^[a-f0-9]{64}$/)
    const catalog = loadTaskCatalog(fileURLToPath(new URL('../fixtures/launcher/catalog/', import.meta.url)))
    const split = splitTaskCatalog(catalog, { seed: 'launcher-seed' })
    const expected = split.heldIn.tasks.length + split.heldOut.tasks.length
    const imageFiles = ['/opt/alaira/dsh/bin.mjs', '/opt/alaira/dsh/private-model-fixture.patch.yml', '/opt/alaira/dsh/audit.patch.yml'] as const
    // The runner pins the test artifact. No approval or image identity comes from the SDK response or candidate.
    const policyDigest = stagedPolicyDigest!
    const descriptor = Object.freeze({ image: image!, entry: imageFiles[0], patches: Object.freeze(imageFiles.slice(1)),
      policyDigest, evaluatorDigest: hashValue({ image, imageFiles, policyDigest, mode: 'keyless-shadow-ci-1' }) })
    const driver = { metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } } } as const
    const supervisor = generateKeyPairSync('ed25519')
    const other = generateKeyPairSync('ed25519')
    const timeLimit = AbortSignal.timeout(150_000)
    const scope = {
      planDigest: campaignPlanDigest(catalog.hash, split.splitsHash, 1, KEYLESS_SHADOW_REQUEST),
      maxExecutions: expected, expiresAt: Date.now() + 150_000,
    }
    const canceled = new AbortController()
    const authority = { signal: AbortSignal.any([timeLimit, canceled.signal]), alive: () => !canceled.signal.aborted }
    const distinctReservations = new Set<string>()
    let verifiedReceipts = 0
    const evaluator: Parameters<typeof runKeylessShadow>[2] = {
      fingerprint: () => descriptor.evaluatorDigest,
      async evaluate(task, _driver, route, auth) {
        const lease = modelFixtureLease(async () => '{"status":"ok"}')
        const session = await DockerEvaluationSession.open({ executable: executable!, image: image! },
          task.manifest.input.fixtures, auth.signal, name => {
            assert.equal(distinctReservations.has(name), false)
            distinctReservations.add(name)
          })
        let runtime: DshSdkRuntime | undefined
        let completed = false
        try {
          for (const file of imageFiles) {
            const match = await session.exec(`test -f ${file} && readlink -f ${file}\n`, auth.signal, 10_000)
            assert.equal(match.status, 'completed')
            assert.equal(match.stdout.trim(), file)
          }
          const measured = await session.exec(`sha256sum ${imageFiles[2]}\n`, auth.signal, 10_000)
          assert.equal(measured.status, 'completed')
          assert.equal(measured.stdout.trim().split(/\s+/, 1)[0], policyDigest)
          const spec = session.sdkStdioProcess('/usr/local/bin/node', [
            imageFiles[0], '--profile', 'sdk', '--patch', imageFiles[1], '--patch', imageFiles[2],
          ])
          runtime = await DshSdkRuntime.connect(new RpcProcess({ ...spec, onRequest: lease.receive }), '/work',
            route, { initializeMs: 60_000 }, auth.signal)
          assert.equal(lease.dispatches(), 0)
          lease.arm(auth.signal)
          const turn = await runtime.prompt(task.manifest.input.instructions!, auth.signal)
          lease.revoke()
          assert.equal(turn.modelCalls, 1)
          assert.equal(lease.dispatches(), 1)
          const policyAudit = await runtime.readEvaluationAudit(turn.sessionId, auth.signal)
          assert.deepEqual(policyAudit, { state: 'complete', violations: 0 })
          completed = true
          verifiedReceipts++
          return { verification: await evaluateTaskInVerifierChild(task, { text: turn.finalResponse }, { signal: auth.signal }),
            policyAudit, cost: { unit: 'tokens', total: turn.inputTokens + turn.outputTokens, modelCalls: turn.modelCalls, complete: false } }
        } finally {
          lease.revoke()
          try { await runtime?.close(completed) } finally { assert.equal((await session.close()).cleanupConfirmed, true) }
        }
      },
    }
    const active = prepareHostShadow(supervisor.publicKey, descriptor, scope, evaluator, catalog, split, driver, authority)
    const signature = sign(null, hostApprovalBytes(active.challenge, descriptor, scope), supervisor.privateKey).toString('hex')
    const wrong = sign(null, hostApprovalBytes(active.challenge, descriptor, scope), other.privateKey).toString('hex')
    const stalePolicy = sign(null, hostApprovalBytes(active.challenge, { ...descriptor, policyDigest: '0'.repeat(64) }, scope), supervisor.privateKey).toString('hex')
    await assert.rejects(active.run(wrong), /invalid or consumed host signature/)
    await assert.rejects(active.run(stalePolicy), /invalid or consumed host signature/)
    const interrupted = new AbortController()
    const interruptedAuthority = { signal: interrupted.signal, alive: () => !interrupted.signal.aborted }
    const revoked = prepareHostShadow(supervisor.publicKey, descriptor, scope, evaluator, catalog, split, driver, interruptedAuthority)
    interrupted.abort()
    await assert.rejects(revoked.run(sign(null, hostApprovalBytes(revoked.challenge, descriptor, scope), supervisor.privateKey).toString('hex')), /invalid or consumed host signature/)
    assert.equal(distinctReservations.size, 0)
    const result = await active.run(signature)
    await assert.rejects(active.run(signature), /invalid or consumed host signature/)
    assert.equal(result.promoted, false)
    assert.equal(result.policyAudit, 'complete')
    assert.equal(result.tasks, expected)
    assert.equal(result.tasks, verifiedReceipts)
    assert.equal(result.tasks, distinctReservations.size)
    assert.equal(result.heldInScore, 1)
    assert.equal(result.heldOutScore, 1)
  },
)
