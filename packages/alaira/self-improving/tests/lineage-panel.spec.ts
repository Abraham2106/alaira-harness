/** WP4.2: local lineage panel projection and disabled-flag gate. */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import type { ExperimentEntry } from '../../experiment-ledger/src/ledger.ts'
import { ExperimentLedger } from '../../experiment-ledger/src/ledger.ts'
import { createHostMarkCredential, issueVerificationMark } from '../../experiment-ledger/src/marks.ts'
import {
  ActiveHarnessPointer,
  ModelHarnessProfileStore,
  computeProfileDigest,
  pointerPath,
} from '../../userland/src/index.ts'
import { identityKey } from '../../userland/src/profile-store.ts'
import {
  assertSelfImprovingLineagePanelSanitized,
  projectSelfImprovingLineageExport,
  projectSelfImprovingLineagePanel,
  SelfImprovingDisabledError,
  serializeSelfImprovingLineageJsonl,
} from '../src/index.ts'
import {
  CampaignAlreadyRunningError,
  CampaignModeDeniedError,
} from '../src/campaign-control.ts'
import {
  resolveSelfImprovingCampaignStartHttp,
  resolveSelfImprovingCampaignStatusHttp,
  resolveSelfImprovingLineageExportHttp,
  resolveSelfImprovingLineagePanelHttp,
} from '../../self-improving-lineage/src/index.ts'

const zero = '0'.repeat(64)

const ledgerEntry: ExperimentEntry = {
  roundId: 'camp-r1',
  candidateId: 'candidate-1',
  diffDigest: zero,
  auditRecord: {
    runId: 'run-lineage',
    driverId: 'driver-lineage',
    origin: 'evaluation',
    phase: 'completed',
    at: '1970-01-01T00:00:00.000Z',
    native: { engine: 'scripted', version: '1.0.0', modelDigest: zero },
    usage: { inputTokens: 1, outputTokens: 1, latencyMs: 1 },
  },
  partitionMetrics: {
    heldIn: { meanP: 0.9, cost: 1, violations: 0 },
    heldOut: { meanP: 0.8, cost: 1, violations: 0 },
  },
  gateVersion: 'gate-v1',
  driverVersion: '1.0.0',
  driverFingerprint: zero,
  seeds: { heldIn: zero, heldOut: zero, sealed: zero },
  decision: 'accept',
  reasonCodes: ['GATE_OK', 'DELTA_IN_OK'],
}

async function ownedTemp(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  onTestFinished(async () => {
    await rm(root, { recursive: true, force: true })
  })
  return root
}

it('projection omits sealed partition and task payload fields', async () => {
  const root = await ownedTemp('alaira-wp42-panel-')
  const ledgerPath = join(root, 'ledger.sqlite')
  const profilesDirectory = join(root, 'profiles')
  const ledger = await ExperimentLedger.open(ledgerPath, 64)
  onTestFinished(() => { ledger.close() })
  ledger.appendCandidate(ledgerEntry)
  ledger.appendCandidate({ ...ledgerEntry, roundId: 'camp-r2', candidateId: 'candidate-2', decision: 'reject', reasonCodes: ['GATE_REJECT'] })
  const mark = issueVerificationMark(
    createHostMarkCredential('kernel-host-lineage'),
    ledger,
    {
      artifactDigest: zero,
      gateVersion: 'gate-v1',
      suiteDigest: zero,
      metricsDigest: zero,
    },
  )
  expect(mark.digest).toMatch(/^[a-f0-9]{64}$/)

  const promptRel = 'userland/prompts/lineage.txt'
  await mkdir(join(root, 'userland', 'prompts'), { recursive: true })
  await writeFile(join(root, promptRel), 'lineage fixture\n', 'utf8')
  const { sha256File } = await import('../../userland/src/profile-store.ts')
  const store = await ModelHarnessProfileStore.open(profilesDirectory, root)
  const body = {
    version: 1 as const,
    identity: { driverId: 'self-improving-host', modelId: 'self-improving-model' },
    revision: 1,
    artifacts: [{ path: promptRel, digest: await sha256File(join(root, promptRel)) }],
    context: {},
  }
  const profile = await store.register({ ...body, digest: computeProfileDigest(body) })
  const pointer = await ActiveHarnessPointer.open(
    pointerPath(profilesDirectory, identityKey(body.identity)),
    store,
  )
  await pointer.activate(profile.digest, mark.digest)

  const panel = projectSelfImprovingLineagePanel(ledger, pointer)
  assertSelfImprovingLineagePanelSanitized(panel)
  expect(panel.rounds).toHaveLength(2)
  expect(panel.rounds.map(row => row.reasonCodes)).toEqual([['GATE_OK', 'DELTA_IN_OK'], ['GATE_REJECT']])
  expect(panel.activeProfile?.profileDigest).toBe(profile.digest)
  expect(panel.marks).toHaveLength(1)
  expect(JSON.stringify(panel)).not.toContain('partitionMetrics')
  expect(JSON.stringify(panel)).not.toContain('meanP')
})

it('projects sealed rollback reason codes without treating dsl as a payload leak', async () => {
  const root = await ownedTemp('alaira-wp42-dsl-reason-')
  const ledgerPath = join(root, 'ledger.sqlite')
  const profilesDirectory = join(root, 'profiles')
  const ledger = await ExperimentLedger.open(ledgerPath, 64)
  onTestFinished(() => { ledger.close() })
  const fromProfile = 'a'.repeat(64)
  const toProfile = 'b'.repeat(64)
  ledger.appendCandidate({
    ...ledgerEntry,
    decision: 'rollback',
    reasonCodes: ['dsl-checkpoint-regression', 'sealed-partition-consumed'],
    transition: { fromProfileDigest: fromProfile, toProfileDigest: toProfile },
    sealedDecision: {
      checkId: 'late-regression',
      policyDigest: zero,
      baselineCheckpointId: 'baseline',
      candidateCheckpointId: 'candidate',
      baselineReceiptDigest: zero,
      candidateReceiptDigest: zero,
      lateRegressions: 1,
    },
  })
  const promptRel = 'userland/prompts/lineage.txt'
  await mkdir(join(root, 'userland', 'prompts'), { recursive: true })
  await writeFile(join(root, promptRel), 'lineage fixture\n', 'utf8')
  const { sha256File } = await import('../../userland/src/profile-store.ts')
  const store = await ModelHarnessProfileStore.open(profilesDirectory, root)
  const body = {
    version: 1 as const,
    identity: { driverId: 'self-improving-host', modelId: 'self-improving-model' },
    revision: 1,
    artifacts: [{ path: promptRel, digest: await sha256File(join(root, promptRel)) }],
    context: {},
  }
  const profile = await store.register({ ...body, digest: computeProfileDigest(body) })
  const pointer = await ActiveHarnessPointer.open(
    pointerPath(profilesDirectory, identityKey(body.identity)),
    store,
  )
  await pointer.activate(profile.digest)

  const panel = projectSelfImprovingLineagePanel(ledger, pointer)
  expect(panel.rounds).toHaveLength(1)
  expect(panel.rounds[0]?.reasonCodes).toEqual(['dsl-checkpoint-regression', 'sealed-partition-consumed'])
  expect(JSON.stringify(panel)).not.toContain('partitionMetrics')
  expect(JSON.stringify(panel)).not.toContain('late-regression')
  expect(() => {
    assertSelfImprovingLineagePanelSanitized({
      ...panel,
      rounds: [{ ...panel.rounds[0]!, extra: { partitionMetrics: { heldIn: { meanP: 1 } } } } as never],
    })
  }).toThrow(/partitionMetrics/)
})

it('refuses the panel API when alaira.selfImproving.enabled is false', async () => {
  const http = await resolveSelfImprovingLineagePanelHttp({
    alairaSelfImproving: {
      readLineagePanel: async () => { throw new SelfImprovingDisabledError() },
    },
  } as never)
  expect(http).toEqual({ status: 404, body: { enabled: false, error: 'self-improving-disabled' } })
})

it('exports JSONL without partition metrics, seeds, audit or sealed payloads', async () => {
  const root = await ownedTemp('alaira-lineage-export-')
  const ledger = await ExperimentLedger.open(join(root, 'ledger.sqlite'), 64)
  onTestFinished(() => { ledger.close() })
  const fromProfile = 'a'.repeat(64)
  const toProfile = 'b'.repeat(64)
  ledger.appendCandidate({
    ...ledgerEntry,
    decision: 'rollback',
    reasonCodes: ['dsl-checkpoint-regression', 'sealed-partition-consumed'],
    transition: { fromProfileDigest: fromProfile, toProfileDigest: toProfile },
    sealedDecision: {
      checkId: 'late-regression',
      policyDigest: zero,
      baselineCheckpointId: 'baseline',
      candidateCheckpointId: 'candidate',
      baselineReceiptDigest: zero,
      candidateReceiptDigest: zero,
      lateRegressions: 1,
    },
  })
  const mark = issueVerificationMark(
    createHostMarkCredential('kernel-host-export'),
    ledger,
    { artifactDigest: zero, gateVersion: 'gate-v1', suiteDigest: zero, metricsDigest: zero },
  )
  const exported = serializeSelfImprovingLineageJsonl(projectSelfImprovingLineageExport(ledger))
  const rows = exported.jsonl.trim().split('\n').map(line => JSON.parse(line) as { kind: string; reasonCodes?: string[] })
  expect(exported.records).toBe(2)
  expect(rows[0]).toMatchObject({
    kind: 'candidate',
    decision: 'rollback',
    reasonCodes: ['dsl-checkpoint-regression', 'sealed-partition-consumed'],
    fromProfileDigest: fromProfile,
    toProfileDigest: toProfile,
  })
  expect(rows[1]).toMatchObject({ kind: 'verification-mark', ledgerSequence: mark.body.ledgerSequence })
  expect(exported.jsonl).not.toContain('partitionMetrics')
  expect(exported.jsonl).not.toContain('meanP')
  expect(exported.jsonl).not.toContain('heldOut')
  expect(exported.jsonl).not.toContain('late-regression')
  expect(exported.jsonl).not.toContain('secret')
  expect(exported.jsonl).not.toContain('apiKey')
  expect(exported.jsonl).not.toContain('"seeds"')
  expect(exported.jsonl).not.toContain('auditRecord')
})

it('refuses lineage export when the self-improving flag is off', async () => {
  const http = await resolveSelfImprovingLineageExportHttp({
    alairaSelfImproving: {
      exportLineageJsonl: async () => { throw new SelfImprovingDisabledError() },
    },
  } as never)
  expect(http.status).toBe(404)
  expect(JSON.parse(http.body)).toEqual({ enabled: false, error: 'self-improving-disabled' })
})

it('refuses campaign status and start when the self-improving flag is off', async () => {
  const status = await resolveSelfImprovingCampaignStatusHttp({
    alairaSelfImproving: {
      readCampaignStatus: async () => { throw new SelfImprovingDisabledError() },
    },
  } as never)
  expect(status).toEqual({ status: 404, body: { enabled: false, error: 'self-improving-disabled' } })
  const start = await resolveSelfImprovingCampaignStartHttp({
    alairaSelfImproving: {
      startCampaignFromUi: async () => { throw new SelfImprovingDisabledError() },
    },
  } as never)
  expect(start).toEqual({ status: 404, body: { enabled: false, error: 'self-improving-disabled' } })
})

it('starts an ordinary campaign and refuses sealed or overlapping starts', async () => {
  const status = await resolveSelfImprovingCampaignStatusHttp({
    alairaSelfImproving: {
      readCampaignStatus: async () => ({
        enabled: true as const, executionMode: 'campaign' as const, campaignId: 'ui-camp', running: false,
      }),
    },
  } as never)
  expect(status.status).toBe(200)
  expect(status.body).toEqual({ enabled: true, executionMode: 'campaign', campaignId: 'ui-camp', running: false })
  const started = await resolveSelfImprovingCampaignStartHttp({
    alairaSelfImproving: {
      startCampaignFromUi: async () => ({
        campaignId: 'ui-camp', roundsCompleted: 1, stopReason: 'tau_par',
      }),
    },
  } as never)
  expect(started).toEqual({
    status: 200,
    body: { campaignId: 'ui-camp', roundsCompleted: 1, stopReason: 'tau_par' },
  })
  expect(JSON.stringify(started.body)).not.toContain('heldOut')
  expect(JSON.stringify(started.body)).not.toContain('partitionMetrics')
  const sealed = await resolveSelfImprovingCampaignStartHttp({
    alairaSelfImproving: {
      startCampaignFromUi: async () => { throw new CampaignModeDeniedError() },
    },
  } as never)
  expect(sealed).toEqual({ status: 409, body: { error: 'campaign-mode-required' } })
  const busy = await resolveSelfImprovingCampaignStartHttp({
    alairaSelfImproving: {
      startCampaignFromUi: async () => { throw new CampaignAlreadyRunningError() },
    },
  } as never)
  expect(busy).toEqual({ status: 409, body: { error: 'campaign-already-running' } })
})

it('serves sanitized JSONL when the export route is enabled', async () => {
  const jsonl = `${JSON.stringify({ kind: 'candidate', decision: 'keep', reasonCodes: ['GATE_OK'] })}\n`
  const http = await resolveSelfImprovingLineageExportHttp({
    alairaSelfImproving: {
      exportLineageJsonl: async () => ({ jsonl, records: 1, sha256: 'a'.repeat(64) }),
    },
  } as never)
  expect(http.status).toBe(200)
  expect(http.contentType).toBe('application/jsonl; charset=utf-8')
  expect(http.body).toBe(jsonl)
  expect(http.records).toBe(1)
  expect(http.body).not.toContain('partitionMetrics')
})
