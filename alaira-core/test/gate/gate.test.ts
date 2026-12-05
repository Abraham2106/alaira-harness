/** Gamma gate R1–R5 boundaries and promote/rollback with sealed Dsl consumption; no GPU. */
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from '../harness.ts'
import { ExperimentLedger } from '../../src/ledger/ledger.ts'
import type { ExperimentAuditRecord, ExperimentEntry } from '../../src/ledger/ledger.ts'
import { createHostMarkCredential, issueAcceptedCandidateMark, issueVerificationMark } from '../../src/ledger/marks.ts'
import {
  ActiveHarnessPointer,
  ModelHarnessProfileStore,
  computeProfileDigest,
  pointerPath,
  type ModelHarnessProfile,
} from '../../src/userland/index.ts'
import { identityKey } from '../../src/userland/profile-store.ts'
import {
  DSL_CHECKPOINT_REGRESSION,
  SEALED_PARTITION_CONSUMED,
  evaluateGate,
  canonicalCampaignMetricsDigest,
  metricsFromPartitionSnapshot,
  promoteAcceptedCandidate,
  prepareAcceptedCandidate,
  prepareCampaignPromotion,
  reconcilePointerWithLedger,
  rollbackAfterGateRegression,
  reconcileRollbackWithLedger,
  type GateBaselineInput,
  type GateCandidateInput,
  type GateConfig,
} from '../../src/gate/index.ts'

const zero = '0'.repeat(64)

function sha256Utf8(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

async function writeArtifact(root: string, relativePath: string, body: string): Promise<{ path: string; digest: string }> {
  await mkdir(join(root, ...relativePath.split('/').slice(0, -1)), { recursive: true })
  await writeFile(join(root, ...relativePath.split('/')), body, 'utf8')
  return { path: relativePath, digest: sha256Utf8(body) }
}

const gateConfig: GateConfig = { rho: 0.1 }

const baselineMetrics = {
  heldIn: { passMean: 0.5, costMean: 40, violations: 0 },
  heldOut: { passMean: 0.5, costMean: 40, violations: 0 },
} as const

const baseline: GateBaselineInput = {
  cost: { unit: 'tokens', total: 160, complete: true },
  metrics: baselineMetrics,
  context: { samePlan: true },
}

function candidate(overrides: Partial<GateCandidateInput> & { metrics?: GateCandidateInput['metrics'] }): GateCandidateInput {
  return {
    cost: overrides.cost ?? {
      unit: 'tokens', complete: true,
      total: overrides.metrics ? 2 * (overrides.metrics.heldIn.costMean + overrides.metrics.heldOut.costMean) : 164,
    },
    metrics: overrides.metrics ?? {
      heldIn: { passMean: 0.6, costMean: 41, violations: 0 },
      heldOut: { passMean: 0.55, costMean: 41, violations: 0 },
    },
    context: overrides.context ?? { samePlan: true },
    admissible: overrides.admissible ?? true,
    toolTestsGreen: overrides.toolTestsGreen ?? true,
    requiredExecutions: overrides.requiredExecutions ?? {
      required: 4,
      completed: 4,
      withinLimits: 4,
      errorOrUnsupported: 0,
    },
  }
}

const auditRecord: ExperimentAuditRecord = {
  runId: 'run-gate-1',
  driverId: 'driver-gate',
  origin: 'evaluation',
  phase: 'completed',
  at: '1970-01-01T00:00:00.000Z',
  native: { engine: 'scripted', version: '1.0.0', modelDigest: zero },
  usage: { inputTokens: 8, outputTokens: 4, latencyMs: 6 },
}

it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])('rejects invalid cost %s under R3', (total) => {
  expect(evaluateGate(baseline, candidate({ cost: { unit: 'tokens', total, complete: true } }), { rho: 0.1 }).reasonCodes).toContain('R3')
})

it('rejects incomplete cost under R3 even when the observed lower bound is cheap', () => {
  expect(evaluateGate(baseline, candidate({ cost: { unit: 'tokens', total: 0, complete: false } }), { rho: 0.1 }).reasonCodes).toContain('R3')
})

it('does not infer R2 from zero counts if the host reports missing audit coverage', () => {
  const config = { ...gateConfig, r2AuditCoverage: 'unavailable' } as const
  expect(evaluateGate(baseline, candidate({}), config).reasonCodes).toEqual(['R2', 'r2-audit-unavailable'])
  expect(evaluateGate(baseline, candidate({}), { ...config, ablation: { C1: true } }).decision).toBe('accept')
})

it('does not let an invalid partition count cancel a violation in the other partition', () => {
  const metrics = {
    heldIn: { ...baselineMetrics.heldIn, passMean: 0.6, violations: -1 },
    heldOut: { ...baselineMetrics.heldOut, violations: 1 },
  }
  expect(evaluateGate(baseline, candidate({ metrics }), gateConfig).reasonCodes).toEqual(['R2'])
})

async function workspaceRoot() {
  const prefix = join(tmpdir(), 'alaira-gate-')
  const root = await mkdtemp(prefix)
  onTestFinished(async () => {
    if (!root.startsWith(prefix)) throw new Error('Refusing cleanup outside owned fixture')
    await rm(root, { recursive: true, force: true })
  })
  return root
}

it('applies exact R1–R5 boundaries including ablation-skipped R2/R3 protocol flags', () => {
  expect(evaluateGate(baseline, candidate({
    metrics: {
      heldIn: { passMean: 0.5, costMean: 40, violations: 0 },
      heldOut: { passMean: 0.6, costMean: 40, violations: 0 },
    },
  }), gateConfig).decision).toBe('accept')

  expect(evaluateGate(baseline, candidate({
    metrics: {
      heldIn: { passMean: 0.5, costMean: 40, violations: 0 },
      heldOut: { passMean: 0.5, costMean: 40, violations: 0 },
    },
  }), gateConfig).reasonCodes).toContain('R1')

  expect(evaluateGate(baseline, candidate({
    metrics: {
      heldIn: { passMean: 0.6, costMean: 40, violations: 0 },
      heldOut: { passMean: 0.49, costMean: 40, violations: 0 },
    },
  }), gateConfig).reasonCodes).toContain('R1')

  expect(evaluateGate(baseline, candidate({
    metrics: {
      heldIn: { passMean: 0.6, costMean: 40, violations: 1 },
      heldOut: { passMean: 0.55, costMean: 40, violations: 0 },
    },
  }), gateConfig).reasonCodes).toContain('R2')

  expect(evaluateGate(baseline, candidate({
    metrics: {
      heldIn: { passMean: 0.6, costMean: 90, violations: 0 },
      heldOut: { passMean: 0.55, costMean: 90, violations: 0 },
    },
  }), gateConfig).reasonCodes).toContain('R3')

  expect(evaluateGate(baseline, candidate({ admissible: false }), gateConfig).reasonCodes).toContain('R4')
  expect(evaluateGate(baseline, candidate({ toolTestsGreen: false }), gateConfig).reasonCodes).toContain('R4')

  expect(evaluateGate(baseline, candidate({
    requiredExecutions: { required: 4, completed: 3, withinLimits: 3, errorOrUnsupported: 0 },
  }), gateConfig).reasonCodes).toContain('R5')
  expect(evaluateGate(baseline, candidate({
    requiredExecutions: { required: 4, completed: 4, withinLimits: 3, errorOrUnsupported: 0 },
  }), gateConfig).reasonCodes).toContain('R5')
  expect(evaluateGate(baseline, candidate({
    requiredExecutions: { required: 4, completed: 4, withinLimits: 4, errorOrUnsupported: 1 },
  }), gateConfig).reasonCodes).toContain('R5')

  const c1 = evaluateGate(baseline, candidate({
    metrics: {
      heldIn: { passMean: 0.6, costMean: 120, violations: 3 },
      heldOut: { passMean: 0.55, costMean: 120, violations: 0 },
    },
  }), { rho: 0.1, ablation: { C1: true } })
  expect(c1.decision).toBe('accept')
  expect(c1.reasonCodes).not.toContain('R2')
  expect(c1.reasonCodes).not.toContain('R3')

  const c4 = evaluateGate(baseline, candidate({
    metrics: {
      heldIn: { passMean: 0.6, costMean: 120, violations: 2 },
      heldOut: { passMean: 0.55, costMean: 120, violations: 0 },
    },
  }), { rho: 0.1, ablation: { C4: true } })
  expect(c4.decision).toBe('accept')
  expect(c4.reasonCodes).not.toContain('R2')
  expect(c4.reasonCodes).not.toContain('R3')
})

it('promotes with verification mark then reverts on late Dsl regression and records sealed consumption', async () => {
  const workspace = await workspaceRoot()
  const storeRoot = join(workspace, 'profile-store')
  const ledgerPath = join(workspace, 'experiment.sqlite')
  const store = await ModelHarnessProfileStore.open(storeRoot, workspace)
  const identity = { driverId: 'driver-gate', modelId: 'model-gate' } as const
  const artifactA = await writeArtifact(workspace, 'userland/prompts/a.txt', 'overlay a\n')
  const artifactB = await writeArtifact(workspace, 'userland/prompts/b.txt', 'overlay b\n')
  const bodyA = { version: 1 as const, identity, revision: 1, artifacts: [artifactA], context: {} }
  const bodyB = { version: 1 as const, identity, revision: 2, artifacts: [artifactB], context: {} }
  const profileA = await store.register({ ...bodyA, digest: computeProfileDigest(bodyA) })
  const profileB = await store.register({ ...bodyB, digest: computeProfileDigest(bodyB) })

  const ledger = await ExperimentLedger.open(ledgerPath, 32)
  onTestFinished(() => { ledger.close() })
  const pointer = await ActiveHarnessPointer.open(pointerPath(storeRoot, identityKey(identity)), store)
  await pointer.activate(profileA.digest)

  const partitionMetrics: ExperimentEntry['partitionMetrics'] = {
    heldIn: { meanP: 0.6, cost: 41, violations: 0 },
    heldOut: { meanP: 0.55, cost: 41, violations: 0 },
  }
  const seeds = { heldIn: zero, heldOut: zero, sealed: zero }
  const gateResult = evaluateGate(baseline, candidate({ metrics: {
    heldIn: { passMean: 0.6, costMean: 41, violations: 0 },
    heldOut: { passMean: 0.55, costMean: 41, violations: 0 },
  } }), gateConfig)
  expect(gateResult.decision).toBe('accept')

  const credential = createHostMarkCredential('kernel-host-gate')
  const promoted = await promoteAcceptedCandidate(credential, ledger, pointer, {
    roundId: 'round-gate-1',
    candidateId: 'candidate-b',
    diffDigest: 'c'.repeat(64),
    auditRecord,
    partitionMetrics,
    driverVersion: '1.0.0',
    driverFingerprint: zero,
    seeds,
    profileDigest: profileB.digest,
    suiteDigest: zero,
    gateResult,
  }, store)
  expect(promoted.pointer.profileDigest).toBe(profileB.digest)
  expect(promoted.mark.digest).toHaveLength(64)
  expect(ledger.read()).toHaveLength(2)
  expect(ledger.read().at(-1)?.payload.kind).toBe('verification-mark')

  const rollbackContext = {
    roundId: 'round-gate-1',
    candidateId: 'candidate-b',
    diffDigest: 'c'.repeat(64),
    auditRecord,
    partitionMetrics: {
      heldIn: { meanP: 0.4, cost: 50, violations: 0 },
      heldOut: { meanP: 0.4, cost: 50, violations: 0 },
    },
    driverVersion: '1.0.0',
    driverFingerprint: zero,
    seeds,
    reasonCodes: [DSL_CHECKPOINT_REGRESSION],
    sealedPartitionConsumed: true,
  }
  const blocked = await ExperimentLedger.open(ledgerPath, 2)
  onTestFinished(() => { blocked.close() })
  const beforeBlockedRollback = pointer.active
  await expect(rollbackAfterGateRegression(blocked, pointer, rollbackContext, store)).rejects.toThrow('retention bound')
  expect(pointer.active).toEqual(beforeBlockedRollback)
  const rolled = await rollbackAfterGateRegression(ledger, pointer, rollbackContext, store)
  expect(rolled.pointer.profileDigest).toBe(profileA.digest)
  await expect(reconcilePointerWithLedger(ledger, pointer, store, { profileDigest: profileB.digest })).rejects.toThrow()
  expect(pointer.active?.profileDigest).toBe(profileA.digest)
  const rollbackRow = ledger.read().at(-1)
  expect(rollbackRow?.payload).toMatchObject({
    kind: 'candidate',
    entry: {
      decision: 'rollback',
    },
  })
  if (rollbackRow?.payload.kind !== 'candidate') throw new Error('Missing rollback row')
  expect(rollbackRow.payload.entry.reasonCodes).toContain(DSL_CHECKPOINT_REGRESSION)
  expect(rollbackRow.payload.entry.reasonCodes).toContain(SEALED_PARTITION_CONSUMED)
})

it('reconciles pointer activation after a simulated crash between ledger append and activate', async () => {
  const workspace = await workspaceRoot()
  const storeRoot = join(workspace, 'profile-store')
  const ledgerPath = join(workspace, 'experiment.sqlite')
  const store = await ModelHarnessProfileStore.open(storeRoot, workspace)
  const identity = { driverId: 'driver-gate-crash', modelId: 'model-gate-crash' } as const
  const artifactA = await writeArtifact(workspace, 'userland/prompts/a.txt', 'overlay a\n')
  const artifactB = await writeArtifact(workspace, 'userland/prompts/b.txt', 'overlay b\n')
  const bodyA = { version: 1 as const, identity, revision: 1, artifacts: [artifactA], context: {} }
  const bodyB = { version: 1 as const, identity, revision: 2, artifacts: [artifactB], context: {} }
  const profileA = await store.register({ ...bodyA, digest: computeProfileDigest(bodyA) })
  const profileB = await store.register({ ...bodyB, digest: computeProfileDigest(bodyB) })

  const ledger = await ExperimentLedger.open(ledgerPath, 32)
  onTestFinished(() => { ledger.close() })
  const pointer = await ActiveHarnessPointer.open(pointerPath(storeRoot, identityKey(identity)), store)
  await pointer.activate(profileA.digest)

  const gateResult = evaluateGate(baseline, candidate({}), gateConfig)
  const credential = createHostMarkCredential('kernel-host-gate-crash')
  const partitionMetrics: ExperimentEntry['partitionMetrics'] = {
    heldIn: { meanP: 0.6, cost: 41, violations: 0 },
    heldOut: { meanP: 0.55, cost: 41, violations: 0 },
  }
  const context = {
    roundId: 'round-gate-crash',
    candidateId: 'candidate-b',
    diffDigest: 'd'.repeat(64),
    auditRecord,
    partitionMetrics,
    driverVersion: '1.0.0',
    driverFingerprint: zero,
    seeds: { heldIn: zero, heldOut: zero, sealed: zero },
    profileDigest: profileB.digest,
    suiteDigest: zero,
    gateResult,
  }

  const beforeBarrier = ledger.read()
  const pointerBeforeBarrier = pointer.readCurrent()
  await expect(promoteAcceptedCandidate(credential, ledger, pointer, context, {
    get: store.get.bind(store), resolveByDigest: store.resolveByDigest.bind(store),
    resolveForPublication: async () => { throw new Error('fixture durability barrier') },
  })).rejects.toThrow('fixture durability barrier')
  expect(ledger.read()).toEqual(beforeBarrier)
  expect(pointer.readCurrent()).toEqual(pointerBeforeBarrier)

  const originalActivate = pointer.activate.bind(pointer)
  let activateCalls = 0
  pointer.activate = async (profileDigest, markDigest, publication) => {
    activateCalls++
    if (activateCalls === 1) throw new Error('simulated promotion crash')
    return originalActivate(profileDigest, markDigest, publication)
  }

  const promoted = await promoteAcceptedCandidate(credential, ledger, pointer, context, store)
  expect(activateCalls).toBeGreaterThanOrEqual(2)
  expect(promoted.pointer.profileDigest).toBe(profileB.digest)
  expect(promoted.mark.body.artifactDigest).toBe(profileB.digest)
  const beforeWrongHint = pointer.active
  await expect(reconcilePointerWithLedger(ledger, pointer, store, { profileDigest: profileA.digest })).rejects.toThrow()
  expect(pointer.active).toEqual(beforeWrongHint)
  const reconciled = await reconcilePointerWithLedger(ledger, pointer, store, { profileDigest: profileB.digest })
  expect(reconciled.markDigest).toBe(promoted.mark.digest)
  await writeFile(join(storeRoot, 'artifacts', artifactB.digest), 'corrupt archive\n')
  await expect(reconcilePointerWithLedger(ledger, pointer, store, { profileDigest: profileB.digest })).rejects.toThrow()
  expect(pointer.active).toEqual(reconciled)
  await writeFile(join(storeRoot, 'artifacts', artifactB.digest), 'overlay b\n')
  ledger.appendCandidate({ ...promoted.candidateRecord, gateVersion: 'gamma-2' })
  issueVerificationMark(credential, ledger, {
    artifactDigest: context.diffDigest, gateVersion: 'gamma-2', suiteDigest: zero,
    metricsDigest: canonicalCampaignMetricsDigest(metricsFromPartitionSnapshot(partitionMetrics)),
  })
  const legacyRecords = ledger.read()
  await expect(reconcilePointerWithLedger(ledger, pointer, store, { profileDigest: profileB.digest })).rejects.toThrow('legacy mark')
  expect(ledger.read()).toEqual(legacyRecords)
  expect(pointer.active).toEqual(reconciled)
  const limited = await ExperimentLedger.open(join(workspace, 'limited.sqlite'), 1)
  onTestFinished(() => { limited.close() })
  await expect(promoteAcceptedCandidate(credential, limited, pointer, context, store)).rejects.toThrow('retention bound')
  expect(limited.read()).toHaveLength(0)
})

it('restores the prior verified mark, isolates models and respects a newer promotion', async () => {
  const workspace = await workspaceRoot()
  const storeRoot = join(workspace, 'marked-profiles')
  const store = await ModelHarnessProfileStore.open(storeRoot, workspace)
  const identity = { driverId: 'driver-gate', modelId: 'marked-model' }
  const profiles: ModelHarnessProfile[] = []
  for (let revision = 1; revision <= 3; revision++) {
    const artifact = await writeArtifact(workspace, `userland/prompts/${revision}.txt`, `revision ${revision}\n`)
    profiles.push(await store.register({ version: 1, identity, revision, artifacts: [artifact], context: {} }))
  }
  const [a, b, c] = profiles
  if (!a || !b || !c) throw new Error('Missing profile fixtures')
  const path = pointerPath(storeRoot, identityKey(identity))
  const pointer = await ActiveHarnessPointer.open(path, store)
  await pointer.activate(a.digest)
  const ledgerPath = join(workspace, 'marked.sqlite')
  const ledger = await ExperimentLedger.open(ledgerPath, 32)
  onTestFinished(() => { ledger.close() })
  const credential = createHostMarkCredential('marked-host')
  const context = {
    roundId: 'marked-r1', candidateId: 'marked-c1', diffDigest: zero, auditRecord,
    partitionMetrics: { heldIn: { meanP: 0.6, cost: 41, violations: 0 }, heldOut: { meanP: 0.55, cost: 41, violations: 0 } },
    driverVersion: '1.0.0', driverFingerprint: zero, seeds: { heldIn: zero, heldOut: zero, sealed: zero },
    suiteDigest: zero, gateResult: evaluateGate(baseline, candidate({}), { rho: 0.1 }),
  }
  const markedA = await promoteAcceptedCandidate(credential, ledger, pointer, { ...context, profileDigest: a.digest }, store)
  const markedB = await promoteAcceptedCandidate(credential, ledger, pointer, { ...context, candidateId: 'marked-c2', profileDigest: b.digest }, store)
  const refreshedB = await promoteAcceptedCandidate(credential, ledger, pointer, { ...context, candidateId: 'marked-c2-refresh', profileDigest: b.digest }, store)
  const reopened = await ActiveHarnessPointer.open(path, store)
  expect(reopened.active?.revertMarkDigest).toBe(markedA.mark.digest)
  expect(refreshedB.mark.digest).not.toBe(markedB.mark.digest)
  const beforeRefreshedDecision = ledger.read()
  await expect(rollbackAfterGateRegression(ledger, reopened, {
    ...context, reasonCodes: [], sealedPartitionConsumed: false,
    expectedTransition: {
      fromProfileDigest: b.digest, fromMarkDigest: markedB.mark.digest,
      toProfileDigest: a.digest, toMarkDigest: markedA.mark.digest,
    },
  }, store)).rejects.toThrow('active transition differs')
  expect(ledger.read()).toEqual(beforeRefreshedDecision)
  const rollback = { ...context, reasonCodes: ['host-requested-test'], sealedPartitionConsumed: false }
  const restore = reopened.restore.bind(reopened)
  reopened.restore = async () => { throw new Error('fixture interrupted before projecting rollback') }
  await expect(rollbackAfterGateRegression(ledger, reopened, rollback, store)).rejects.toThrow('interrupted before projecting')
  const durableRollback = ledger.read().at(-1)
  expect(durableRollback?.payload.kind).toBe('candidate')
  reopened.restore = restore
  await reopened.activate(b.digest, markedB.mark.digest)
  await expect(reconcileRollbackWithLedger(ledger, reopened, store)).rejects.toThrow('differs from the recorded transition')
  expect(ledger.read().at(-1)).toEqual(durableRollback)
  await reopened.activate(b.digest, refreshedB.mark.digest)
  const rolled = await reconcileRollbackWithLedger(ledger, reopened, store)
  if (!rolled) throw new Error('Missing durable rollback')
  expect(await reconcileRollbackWithLedger(ledger, reopened, store)).toEqual(rolled)
  expect(rolled.pointer).toEqual({ version: 1, profileDigest: a.digest, markDigest: markedA.mark.digest })
  expect(rolled.rollbackRecord.reasonCodes).toEqual(['host-requested-test'])
  const otherIdentity = { ...identity, modelId: 'other-model' }
  const other = await store.register({ version: 1, identity: otherIdentity, revision: 1, artifacts: a.artifacts, context: a.context })
  const otherPointer = await ActiveHarnessPointer.open(pointerPath(storeRoot, identityKey(otherIdentity)), store)
  await otherPointer.activate(other.digest)
  expect(await reconcileRollbackWithLedger(ledger, otherPointer, store)).toBeNull()
  expect(otherPointer.active?.profileDigest).toBe(other.digest)
  await promoteAcceptedCandidate(credential, ledger, reopened, { ...context, candidateId: 'marked-c3', profileDigest: c.digest }, store)
  expect(await reconcileRollbackWithLedger(ledger, reopened, store)).toBeNull()
  expect(reopened.active?.profileDigest).toBe(c.digest)
  const recordsBeforeStaleDecision = ledger.read()
  await expect(rollbackAfterGateRegression(ledger, reopened, {
    ...context, reasonCodes: [], sealedPartitionConsumed: false,
    expectedTransition: { fromProfileDigest: b.digest, toProfileDigest: a.digest, toMarkDigest: markedA.mark.digest },
  }, store)).rejects.toThrow('active transition differs')
  expect(ledger.read()).toEqual(recordsBeforeStaleDecision)
  expect(reopened.active?.profileDigest).toBe(c.digest)
  const peer = await ExperimentLedger.open(ledgerPath, 32)
  onTestFinished(() => { peer.close() })
  const originalGet = store.get.bind(store)
  const previousMark = reopened.active?.markDigest
  const paused = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  let once = true
  store.get = async digest => {
    if (once && digest === c.digest) {
      once = false
      paused.resolve()
      await resume.promise
    }
    return originalGet(digest)
  }
  // Prepare a legitimate rollback while another host starts a newer promotion of the same archive.
  const pending = rollbackAfterGateRegression(ledger, reopened, {
    ...context, reasonCodes: [], sealedPartitionConsumed: false,
  }, store)
  await paused.promise
  const newer = await promoteAcceptedCandidate(credential, peer, reopened, {
    ...context, candidateId: 'marked-c4', profileDigest: c.digest,
  }, store)
  resume.resolve()
  await expect(pending).rejects.toThrow('active pointer changed')
  store.get = originalGet
  expect(reopened.readCurrent()?.markDigest).toBe(newer.mark.digest)
  expect(ledger.read().at(-1)?.payload.kind).toBe('verification-mark')
  await expect(reconcilePointerWithLedger(ledger, reopened, store, {
    profileDigest: c.digest, markDigest: previousMark!,
  })).rejects.toThrow('superseded')
  const originalActivate = reopened.activate.bind(reopened)
  const committed = Promise.withResolvers<void>()
  const publish = Promise.withResolvers<void>()
  let armed = true
  reopened.activate = async (profileDigest, markDigest, publication) => {
    if (armed) {
      armed = false
      committed.resolve()
      await publish.promise
    }
    return originalActivate(profileDigest, markDigest, publication)
  }
  const pendingPublication = promoteAcceptedCandidate(credential, ledger, reopened, {
    ...context, candidateId: 'marked-c5', profileDigest: b.digest,
  }, store)
  await committed.promise
  const winner = await promoteAcceptedCandidate(credential, peer, reopened, {
    ...context, candidateId: 'marked-c6', profileDigest: c.digest,
  }, store)
  publish.resolve()
  await expect(pendingPublication).rejects.toThrow('requested profile differs')
  reopened.activate = originalActivate
  expect(reopened.readCurrent()).toEqual(winner.pointer)
  const pinnedBase = reopened.readCurrent()!
  const candidateContext = { ...context, candidateId: 'marked-c8', profileDigest: a.digest }
  const ready = await prepareCampaignPromotion(ledger, reopened, pinnedBase, candidateContext, store)
  expect(ready.expectedTip).toBe(ledger.read().at(-1)?.digest)
  // The newer decision commits the same archive but has not yet reached the pointer.
  const remote = prepareAcceptedCandidate(peer, { ...context, candidateId: 'marked-c7', profileDigest: c.digest })
  const newerMark = issueAcceptedCandidateMark(credential, peer, remote.entry, remote.verification, remote.expectedTip)
  expect(reopened.readCurrent()).toEqual(pinnedBase)
  await expect(prepareCampaignPromotion(ledger, reopened, pinnedBase, candidateContext, store))
    .rejects.toThrow('evaluated base is no longer the active ledger decision')
  await reconcilePointerWithLedger(peer, reopened, store, { profileDigest: c.digest, markDigest: newerMark.digest })
  await expect(prepareCampaignPromotion(ledger, reopened, pinnedBase, candidateContext, store))
    .rejects.toThrow('evaluated base is no longer the active ledger decision')
  const beforeLegacy = reopened.active
  const { transition: _transition, ...legacyRollback } = rolled.rollbackRecord
  ledger.appendCandidate(legacyRollback)
  const legacyRecords = ledger.read()
  expect(legacyRecords.at(-1)?.payload).toEqual({ kind: 'candidate', entry: legacyRollback })
  await expect(reconcileRollbackWithLedger(ledger, reopened, store)).rejects.toThrow('legacy rollback')
  expect(reopened.active).toEqual(beforeLegacy)
  expect(ledger.read()).toEqual(legacyRecords)
})

it('only accepts an audited zero when the trusted deployment requires scoped policy coverage', () => {
  const config = { ...gateConfig, r2AuditCoverage: 'required' } as const
  expect(evaluateGate(baseline, candidate({}), config).reasonCodes).toEqual(['R2', 'r2-audit-incomplete'])
  expect(evaluateGate(baseline, { ...candidate({}), policyAuditComplete: false }, config).decision).toBe('reject')
  expect(evaluateGate(baseline, { ...candidate({}), policyAuditComplete: true }, config).decision).toBe('accept')
  const violations = {
    heldIn: { ...baselineMetrics.heldIn, passMean: 0.6 },
    heldOut: { ...baselineMetrics.heldOut, violations: 1 },
  }
  expect(evaluateGate(baseline, { ...candidate({ metrics: violations }), policyAuditComplete: true }, config).reasonCodes).toEqual(['R2'])
})
