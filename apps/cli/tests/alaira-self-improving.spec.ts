/** REAL app-boot/Loader composition; only the model is substituted. Lib mode uses plain Node. */
import { access, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from 'vitest'
import { runLoaderSmoke } from '@deepseek-ai/dsh-loader-smoke'
import { loadTaskCatalog, splitTaskCatalog, sealedTaskRefDigest } from '@deepseek-ai/dsh-alaira-task-suite'

const fixture = new URL('../../../packages/bundle/web-app/tests/fixtures/alaira-self-improving/', import.meta.url)
const binScript = fileURLToPath(new URL('runner.mjs', fixture))
const configPath = fileURLToPath(new URL('cordis.yml', fixture))
const tsconfigPath = fileURLToPath(new URL('../../../tsconfig.json', import.meta.url))
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))

it('routes local driver evaluation and proposals through the bound provider in the compiled Loader host', async () => {
  const result = await runLoaderSmoke({
    label: 'Alaira Loader local proposer route', tempDirPrefix: 'alaira-loader-local-proposer-route-',
    binScript, libBinScript: binScript, configPath, tsconfigPath, sourceImport: 'tsx/esm', processTimeoutMs: 60_000,
    env: { ALAIRA_TEST_DRIVER_ID: 'alaira-qvac', DSH_WORKSPACE_ROOT: undefined, DSH_TELEMETRY: 'off' },
    inspect: async (cwd) => {
      const requests = (await readFile(join(cwd, 'requests.jsonl'), 'utf8')).trim().split('\n')
        .map(line => JSON.parse(line) as { provider: string; messages: { content: { type: string; text?: string }[] }[] })
      expect(requests).toHaveLength(11)
      expect(requests.every(request => request.provider === 'alaira-qvac')).toBe(true)
      expect(requests.some(request => request.messages.some(message => message.content.some(block =>
        block.type === 'text' && block.text?.includes('Return ONLY JSON for one harness patch candidate.'),
      )))).toBe(true)
    },
  })
  expect(JSON.parse(result.stdout)).toMatchObject({ roundsCompleted: 1 })
}, 60_000)

interface RecordView {
  step?: string
  payload: {
    kind?: string
    stage?: string
    total?: number
    unit?: string
    complete?: boolean
    entry?: {
      decision: string
      reasonCodes: string[]
      transition?: { fromProfileDigest: string; toProfileDigest: string; toMarkDigest?: string }
      sealedDecision?: {
        checkId: string
        policyDigest: string
        lateRegressions: number
        baselineReceiptDigest: string
        candidateReceiptDigest: string
      }
    }
    mark?: { gateVersion: string; artifactDigest: string }
  }
}
function records(path: string, table: 'journal_steps' | 'experiment_records'): RecordView[] {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return db.prepare(`SELECT record FROM ${table} ORDER BY sequence`).all().map((row) => {
      if (typeof row.record !== 'string') throw new Error('Missing durable record')
      return JSON.parse(row.record) as RecordView
    })
  } finally { db.close() }
}

it.each(['normal', 'C4'])('runs fixture campaign via registered product API and reopens its ledger: %s', async (condition) => {
  const prefix = join(tmpdir(), 'alaira-loader-product-api-'), cwd = await mkdtemp(prefix)
  onTestFinished(async () => {
    if (!cwd.startsWith(prefix)) throw new Error('Refusing cleanup outside owned product API fixture')
    await rm(cwd, { recursive: true, force: true })
  })
  const options = {
    label: `Alaira product API fixture ${condition}`, cwd, binScript, libBinScript: binScript, configPath, tsconfigPath,
    sourceImport: 'tsx/esm' as const, processTimeoutMs: 60_000,
  }
  const env = { ALAIRA_TEST_PRODUCT_API: '1', ALAIRA_TEST_ABLATION: condition, DSH_WORKSPACE_ROOT: undefined, DSH_TELEMETRY: 'off' }
  const first = JSON.parse((await runLoaderSmoke({ ...options, env })).stdout)
  expect(first.denied.status).toBe(401)
  expect(first.before.status).toBe(200)
  expect(JSON.parse(first.before.body)).toMatchObject({ enabled: true, running: false })
  expect(first.start.status).toBe(200)
  expect(JSON.parse(first.start.body)).toMatchObject({ roundsCompleted: 1 })
  expect(JSON.parse(first.after.body)).toMatchObject({ running: false })
  expect(first.panel.status).toBe(200)
  expect(first.exported.status).toBe(200)
  expect(first.exported.headers['content-type']).toContain('application/jsonl')
  expect(first.exported.headers['x-alaira-lineage-sha256']).toMatch(/^[a-f0-9]{64}$/)
  const lines = first.exported.body.trim().split('\n').map((line: string) => JSON.parse(line))
  expect(lines.some((line: { decision?: string }) => line.decision === (condition === 'C4' ? 'accept' : 'reject'))).toBe(true)
  for (const secret of ['AUTHORING_BASE', 'CANDIDATE_ACTIVE', 'For loader-task-', 'Return ONLY JSON']) {
    expect(first.panel.body).not.toContain(secret)
    expect(first.exported.body).not.toContain(secret)
  }
  const requests = await readFile(join(cwd, 'requests.jsonl'), 'utf8')
  const ledger = records(join(cwd, 'ledger.sqlite'), 'experiment_records')
  const profileRoot = join(cwd, 'profiles')
  const revisions = await Promise.all((await readdir(join(profileRoot, 'revisions'))).map(async file =>
    JSON.parse(await readFile(join(profileRoot, 'revisions', file), 'utf8')) as { revision: number; digest: string }))
  const baseline = revisions.find(profile => profile.revision === 1)
  if (!baseline) throw new Error('Missing archived baseline')
  const pointers = await readdir(join(profileRoot, 'pointers'))
  expect(pointers).toHaveLength(1)
  const pointerPath = join(profileRoot, 'pointers', pointers[0] ?? '')
  const pointerText = await readFile(pointerPath, 'utf8')
  const pointer = JSON.parse(pointerText) as { profileDigest: string; markDigest?: string; revertDigest?: string }
  if (condition === 'C4') {
    expect(pointer.profileDigest).not.toBe(baseline.digest)
    expect(pointer.revertDigest).toBe(baseline.digest)
    expect(pointer.markDigest).toMatch(/^[a-f0-9]{64}$/)
  } else {
    expect(pointer.profileDigest).toBe(baseline.digest)
    expect(pointer.markDigest).toBeUndefined()
  }
  const reopened = JSON.parse((await runLoaderSmoke({ ...options, env: { ...env, ALAIRA_TEST_RESTART: '1' } })).stdout)
  expect(reopened.start.status).toBe(200)
  expect(reopened.exported.body).toBe(first.exported.body)
  expect(reopened.panel.body).toBe(first.panel.body)
  expect(records(join(cwd, 'ledger.sqlite'), 'experiment_records')).toEqual(ledger)
  expect(await readFile(pointerPath, 'utf8')).toBe(pointerText)
  expect(await readFile(join(cwd, 'requests.jsonl'), 'utf8')).toBe(requests)
}, 150_000)

it('runs baseline-only product control once and preserves per-task evidence across reopening', async () => {
  const prefix = join(tmpdir(), 'alaira-loader-baseline-api-'), cwd = await mkdtemp(prefix)
  onTestFinished(async () => {
    if (!cwd.startsWith(prefix)) throw new Error('Refusing cleanup outside owned baseline fixture')
    await rm(cwd, { recursive: true, force: true })
  })
  const options = { label: 'Alaira baseline product API fixture', cwd, binScript, libBinScript: binScript, configPath, tsconfigPath,
    sourceImport: 'tsx/esm' as const, processTimeoutMs: 60_000 }
  const env = { ALAIRA_TEST_PRODUCT_API: '1', ALAIRA_TEST_MODE: 'baseline', DSH_WORKSPACE_ROOT: undefined, DSH_TELEMETRY: 'off' }
  const first = JSON.parse((await runLoaderSmoke({ ...options, env })).stdout)
  expect(first.start.status).toBe(200)
  const receipt = JSON.parse(first.start.body)
  expect(receipt).toMatchObject({ evaluationId: 'loader-campaign', evidenceRecords: 5,
    executions: { required: 5, completed: 5, errorOrUnsupported: 0 }, cost: { complete: true } })
  expect(receipt.profileDigest).toMatch(/^[a-f0-9]{64}$/)
  for (const key of ['planDigest', 'modelDigest', 'evaluatorDigest']) expect(receipt.comparison[key]).toMatch(/^[a-f0-9]{64}$/)
  const requests = await readFile(join(cwd, 'requests.jsonl'), 'utf8')
  expect(requests.trim().split('\n')).toHaveLength(5)
  expect(requests.trim().split('\n').map(line => JSON.parse(line))).toEqual(
    expect.arrayContaining([expect.objectContaining({ temperature: 0, maxTokens: 128 })]),
  )
  expect(requests).not.toContain('Return ONLY JSON')
  const ledger = records(join(cwd, 'ledger.sqlite'), 'experiment_records')
  expect(ledger).toHaveLength(0)
  const journal = records(join(cwd, 'journal.sqlite'), 'journal_steps')
  expect(journal.map(row => row.step)).toEqual(['baseline_start', 'baseline_complete'])
  const reopened = JSON.parse((await runLoaderSmoke({ ...options, env: { ...env, ALAIRA_TEST_RESTART: '1' } })).stdout)
  expect(reopened.start.status).toBe(400)
  expect(await readFile(join(cwd, 'requests.jsonl'), 'utf8')).toBe(requests)
  expect(records(join(cwd, 'journal.sqlite'), 'journal_steps')).toEqual(journal)
  expect(records(join(cwd, 'ledger.sqlite'), 'experiment_records')).toEqual(ledger)
}, 120_000)

it.each(['none', 'before-rollback-pointer', 'after-rollback-pointer', 'kept', 'incomplete', 'wrong-model', 'prior-driver'])(
  'rolls back an observed sealed regression to its prior valid mark; crash=%s', async (phase) => {
    const prefix = join(tmpdir(), 'alaira-loader-sealed-decision-'), cwd = await mkdtemp(prefix)
    onTestFinished(async () => {
      if (!cwd.startsWith(prefix)) throw new Error('Refusing cleanup outside owned sealed decision fixture')
      await rm(cwd, { recursive: true, force: true })
    })
    const options = {
      label: `Alaira sealed decision ${phase}`, cwd, binScript, libBinScript: binScript, configPath, tsconfigPath,
      sourceImport: 'tsx/esm' as const, processTimeoutMs: 60_000,
    }
    const env = {
      ALAIRA_TEST_ABLATION: 'C4', ALAIRA_TEST_SEALED_REGRESSION: '1', DSH_WORKSPACE_ROOT: undefined, DSH_TELEMETRY: 'off',
    }
    await runLoaderSmoke({ ...options, env })
    const files = await readdir(join(cwd, 'profiles/pointers'))
    const path = join(cwd, 'profiles/pointers', files[0] ?? '')
    const baseline = JSON.parse(await readFile(path, 'utf8')) as { profileDigest: string; markDigest: string }
    const secondEnv = {
      ...env, ALAIRA_TEST_RESTART: '1', ALAIRA_TEST_SECOND_PROMOTION: '1', ALAIRA_TEST_CAMPAIGN_ID: 'late-campaign',
      ALAIRA_TEST_DRIVER_VERSION: phase === 'prior-driver' ? '2' : undefined,
    }
    await runLoaderSmoke({ ...options, env: secondEnv })
    const current = JSON.parse(await readFile(path, 'utf8')) as {
      profileDigest: string
      markDigest: string
      revertDigest: string
      revertMarkDigest: string
    }
    expect(current.revertDigest).toBe(baseline.profileDigest)
    expect(current.revertMarkDigest).toBe(baseline.markDigest)
    expect(records(join(cwd, 'ledger.sqlite'), 'experiment_records')).toHaveLength(4)
    const sealed = splitTaskCatalog(loadTaskCatalog(join(cwd, 'catalog')), { seed: 'loader-campaign' }).sealed.tasks[0]
    if (!sealed) throw new Error('Missing sealed decision fixture task')
    const registration = {
      statePath: join(cwd, 'sealed.sqlite'), nSl: 2,
      checkpoints: [
        { id: 'baseline', taskRefDigest: sealedTaskRefDigest(sealed), profileDigest: baseline.profileDigest },
        { id: 'candidate', taskRefDigest: sealedTaskRefDigest(sealed), profileDigest: current.profileDigest },
      ],
      regressionChecks: [{ id: 'late-regression', baselineCheckpointId: 'baseline', candidateCheckpointId: 'candidate' }],
    }
    const independentEnv = { ...secondEnv, ALAIRA_TEST_SEALED: '1', ALAIRA_TEST_SEALED_CONFIG: JSON.stringify(registration) }
    for (const checkpointId of ['baseline', 'candidate']) {
      await runLoaderSmoke({ ...options, env: {
        ...independentEnv, ALAIRA_TEST_CHECKPOINT_ID: checkpointId,
        ALAIRA_TEST_SEALED_KEEP: phase === 'kept' ? '1' : undefined,
        ALAIRA_TEST_MISSING_USAGE: phase === 'incomplete' ? '1' : undefined,
        ALAIRA_TEST_DRIVER_VERSION: phase === 'prior-driver' || phase === 'wrong-model' && checkpointId === 'candidate' ? '2' : undefined,
      } })
    }
    const requests = await readFile(join(cwd, 'requests.jsonl'), 'utf8')
    const journal = records(join(cwd, 'journal.sqlite'), 'journal_steps')
    const applyEnv = { ...independentEnv, ALAIRA_TEST_APPLY_SEALED_CHECK: 'late-regression' }
    if (phase === 'kept' || phase === 'incomplete' || phase === 'wrong-model' || phase === 'prior-driver') {
      const decision = await runLoaderSmoke({ ...options, env: applyEnv, expectedExitCode: phase === 'kept' ? 0 : 1 })
      if (phase === 'kept') {
        expect(JSON.parse(decision.stdout)).toEqual({ checkId: 'late-regression', decision: 'kept', lateRegressions: 0 })
      }
      else expect(decision.stderr).toContain(phase === 'prior-driver'
        ? 'profiles differ from their verified evaluations' : 'incomplete or incomparable observations')
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(current)
      expect(records(join(cwd, 'ledger.sqlite'), 'experiment_records')).toHaveLength(4)
      expect(records(join(cwd, 'journal.sqlite'), 'journal_steps')).toEqual(journal)
      expect(await readFile(join(cwd, 'requests.jsonl'), 'utf8')).toBe(requests)
      return
    }
    const first = await runLoaderSmoke({
      ...options, env: { ...applyEnv, ALAIRA_TEST_CRASH: phase === 'none' ? undefined : phase },
      expectedExitCode: phase === 'none' ? 0 : 86,
    })
    if (phase === 'none') {
      expect(JSON.parse(first.stdout)).toEqual({ checkId: 'late-regression', decision: 'rolled_back', lateRegressions: 1 })
    }
    const ledger = records(join(cwd, 'ledger.sqlite'), 'experiment_records')
    expect(ledger).toHaveLength(5)
    expect(ledger[4]?.payload.entry).toMatchObject({
      decision: 'rollback', reasonCodes: ['dsl-checkpoint-regression', 'sealed-partition-consumed'],
      transition: { fromProfileDigest: current.profileDigest, toProfileDigest: baseline.profileDigest, toMarkDigest: baseline.markDigest },
      sealedDecision: { checkId: 'late-regression', lateRegressions: 1 },
    })
    expect(ledger[4]?.payload.entry?.sealedDecision?.baselineReceiptDigest).toMatch(/^[a-f0-9]{64}$/)
    expect(ledger[4]?.payload.entry?.sealedDecision?.candidateReceiptDigest).toMatch(/^[a-f0-9]{64}$/)
    const recovered = await runLoaderSmoke({ ...options, env: { ...applyEnv, ALAIRA_TEST_CRASH: undefined } })
    expect(JSON.parse(recovered.stdout)).toEqual({ checkId: 'late-regression', decision: 'rolled_back', lateRegressions: 1 })
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
      version: 1, profileDigest: baseline.profileDigest, markDigest: baseline.markDigest,
    })
    expect(records(join(cwd, 'ledger.sqlite'), 'experiment_records')).toEqual(ledger)
    expect(records(join(cwd, 'journal.sqlite'), 'journal_steps')).toEqual(journal)
    expect(await readFile(join(cwd, 'requests.jsonl'), 'utf8')).toBe(requests)
    const resumed = await runLoaderSmoke({ ...options, env: secondEnv })
    expect(JSON.parse(resumed.stdout)).toMatchObject({ stopReason: 'rolled_back', roundsCompleted: 0 })
    expect(await readFile(join(cwd, 'requests.jsonl'), 'utf8')).toBe(requests)
    expect(records(join(cwd, 'ledger.sqlite'), 'experiment_records')).toEqual(ledger)
  }, 240_000,
)

it.each([false, true])('runs an independent sealed Loader process with durable consumption; crash=%s', async (crash) => {
  const prefix = join(tmpdir(), 'alaira-loader-sealed-'), cwd = await mkdtemp(prefix)
  onTestFinished(async () => {
    if (!cwd.startsWith(prefix)) throw new Error('Refusing cleanup outside owned sealed fixture')
    await rm(cwd, { recursive: true, force: true })
  })
  const options = {
    label: 'Alaira independent sealed', cwd, binScript, libBinScript: binScript, configPath, tsconfigPath,
    sourceImport: 'tsx/esm' as const, processTimeoutMs: 60_000,
  }
  const env = { ALAIRA_TEST_ABLATION: 'C4', DSH_WORKSPACE_ROOT: undefined, DSH_TELEMETRY: 'off' }
  await runLoaderSmoke({ ...options, env })
  const catalog = loadTaskCatalog(join(cwd, 'catalog'))
  const split = splitTaskCatalog(catalog, { seed: 'loader-campaign' })
  const sealed = split.sealed.tasks[0]
  if (!sealed) throw new Error('Missing sealed partition fixture')
  const requestsBefore = await readFile(join(cwd, 'requests.jsonl'), 'utf8')
  expect(requestsBefore.trim().split('\n')).toHaveLength(11)
  expect(requestsBefore).not.toContain(`For ${sealed.id},`)
  const pointerFiles = await readdir(join(cwd, 'profiles/pointers'))
  const pointerPath = join(cwd, 'profiles/pointers', pointerFiles[0] ?? '')
  const pointerBefore = await readFile(pointerPath, 'utf8')
  const pointer = JSON.parse(pointerBefore) as { profileDigest: string }
  const ledgerBefore = records(join(cwd, 'ledger.sqlite'), 'experiment_records')
  const journalBefore = records(join(cwd, 'journal.sqlite'), 'journal_steps')
  const registration = {
    statePath: join(cwd, 'sealed.sqlite'), nSl: 1,
    checkpoints: [{ id: 'cp-1', taskRefDigest: sealedTaskRefDigest(sealed), profileDigest: pointer.profileDigest }],
  }
  const sealedEnv = {
    ...env, ALAIRA_TEST_RESTART: '1', ALAIRA_TEST_SEALED: '1', ALAIRA_TEST_SEALED_CONFIG: JSON.stringify(registration),
  }
  if (!crash) {
    const wrongMode = await runLoaderSmoke({
      ...options, expectedExitCode: 1, env: { ...sealedEnv, ALAIRA_TEST_MODE: 'campaign' },
    })
    expect(wrongMode.stderr).toContain('separate sealed host mode required')
    const wrongOperation = await runLoaderSmoke({
      ...options, expectedExitCode: 1, env: { ...sealedEnv, ALAIRA_TEST_FORCE_CAMPAIGN: '1' },
    })
    expect(wrongOperation.stderr).toContain('sealed host cannot run the ordinary campaign')
    expect(await readFile(join(cwd, 'requests.jsonl'), 'utf8')).toBe(requestsBefore)
  }
  const result = await runLoaderSmoke({
    ...options, expectedExitCode: crash ? 86 : 0,
    env: { ...sealedEnv, ALAIRA_TEST_CRASH: crash ? 'after-sealed-reservation' : undefined },
  })
  const requestsAfter = await readFile(join(cwd, 'requests.jsonl'), 'utf8')
  if (crash) expect(requestsAfter).toBe(requestsBefore)
  else {
    expect(JSON.parse(result.stdout)).toMatchObject({
      checkpointId: 'cp-1', profileDigest: pointer.profileDigest,
      cost: { unit: 'tokens', total: 80, modelCalls: 1, complete: true },
      metrics: { meanP: 1, cost: 80, violations: 0 },
      executions: { required: 1, completed: 1, withinLimits: 1, errorOrUnsupported: 0 },
    })
    const requests = requestsAfter.trim().split('\n')
    expect(requests).toHaveLength(12)
    expect(requests[11]).toContain(`For ${sealed.id},`)
    expect(requests[11]).toContain('CANDIDATE_ACTIVE')
    expect(requests[11]).not.toContain('Return ONLY JSON')
  }
  const state = new DatabaseSync(join(cwd, 'sealed.sqlite'), { readOnly: true })
  try {
    expect(state.prepare('SELECT count(*) AS total FROM reservations').get()?.total).toBe(1)
    expect(state.prepare('SELECT count(*) AS total FROM settlements').get()?.total).toBe(crash ? 0 : 1)
    if (!crash) {
      const receipt = state.prepare('SELECT receipt FROM settlements WHERE id=?').get('cp-1')?.receipt
      if (typeof receipt !== 'string') throw new Error('Missing persisted sealed receipt')
      expect(JSON.parse(receipt)).toMatchObject({ status: 'completed', result: { profileDigest: pointer.profileDigest } })
      expect(receipt).not.toContain(`For ${sealed.id},`)
      expect(receipt).not.toContain('CANDIDATE_ACTIVE')
    }
  } finally { state.close() }
  const denied = await runLoaderSmoke({ ...options, env: { ...sealedEnv, ALAIRA_TEST_CRASH: undefined }, expectedExitCode: 1 })
  expect(denied.stderr).toContain('checkpoint already consumed')
  expect(await readFile(join(cwd, 'requests.jsonl'), 'utf8')).toBe(requestsAfter)
  expect(await readFile(pointerPath, 'utf8')).toBe(pointerBefore)
  expect(records(join(cwd, 'ledger.sqlite'), 'experiment_records')).toEqual(ledgerBefore)
  expect(records(join(cwd, 'journal.sqlite'), 'journal_steps')).toEqual(journalBefore)
}, 180_000)

it.each([
  { label: 'normal', condition: 'normal', defaults: false },
  { label: 'C4', condition: 'C4', defaults: false },
  { label: 'C4 with owner-resolved paths', condition: 'C4', defaults: true },
])('runs $label through the real Loader and persists its decision', async ({ condition, defaults }) => {
  await runLoaderSmoke({
    label: `Alaira Loader ${condition}`, tempDirPrefix: 'alaira-loader-', binScript, libBinScript: binScript,
    configPath, tsconfigPath, sourceImport: 'tsx/esm', processTimeoutMs: 60_000,
    env: {
      ALAIRA_TEST_ABLATION: condition, ALAIRA_TEST_DEFAULTS: defaults ? '1' : undefined,
      DSH_WORKSPACE_ROOT: undefined, DSH_TELEMETRY: 'off',
    },
    inspect: async (cwd) => {
      const profilesRoot = join(cwd, defaults ? 'alaira/profiles' : 'profiles')
      expect(await readFile(join(cwd, 'userland/prompts/base.txt'), 'utf8')).toBe('AUTHORING_BASE\n')
      expect(await readFile(join(cwd, 'kernel/immutable.txt'), 'utf8')).toBe('KERNEL_UNCHANGED\n')
      const requests = (await readFile(join(cwd, 'requests.jsonl'), 'utf8')).trim().split('\n')
      expect(requests, JSON.stringify(records(join(cwd, 'journal.sqlite'), 'journal_steps'))).toHaveLength(11)
      expect(requests.slice(0, 5).every(row => row.includes('AUTHORING_BASE'))).toBe(true)
      expect(requests.slice(6).every(row => row.includes('CANDIDATE_ACTIVE'))).toBe(true)
      const costs = records(join(cwd, 'journal.sqlite'), 'journal_steps').filter(row => row.step === 'cost_observation')
      expect(costs).toHaveLength(3)
      expect(costs.every(row => row.payload.unit === 'tokens' && row.payload.complete === true)).toBe(true)
      expect(costs.reduce((sum, row) => sum + (row.payload.total ?? Number.NaN), 0)).toBe(448)
      const ledger = records(join(cwd, 'ledger.sqlite'), 'experiment_records')
      const marks = ledger.filter(row => row.payload.kind === 'verification-mark')
      if (condition === 'C4') {
        expect(marks).toHaveLength(1)
        expect(marks[0]?.payload.mark?.gateVersion).toBe('gamma-3')
        const pointers = await readdir(join(profilesRoot, 'pointers'))
        expect(pointers).toHaveLength(1)
        const pointer = JSON.parse(await readFile(join(profilesRoot, 'pointers', pointers[0] ?? ''), 'utf8')) as {
          profileDigest: string
          markDigest: string
        }
        expect(pointer.markDigest).toMatch(/^[a-f0-9]{64}$/)
        const digest = pointer.profileDigest
        expect(marks[0]?.payload.mark?.artifactDigest).toBe(digest)
        if (!digest || !/^[a-f0-9]{64}$/.test(digest)) throw new Error('Missing promoted profile identity')
        const profile = JSON.parse(await readFile(join(profilesRoot, 'revisions', `${digest}.json`), 'utf8')) as {
          artifacts: { path: string; digest: string }[]
        }
        const candidate = profile.artifacts.find(artifact => artifact.path === 'userland/prompts/candidate.txt')
        if (!candidate || !/^[a-f0-9]{64}$/.test(candidate.digest)) throw new Error('Missing archived candidate')
        expect(await readFile(join(profilesRoot, 'artifacts', candidate.digest), 'utf8')).toBe('CANDIDATE_ACTIVE\n')
        expect(await readdir(join(profilesRoot, 'revisions'))).toHaveLength(2)
      } else {
        expect(marks).toHaveLength(0)
        // The rejected candidate stays archived: it was evaluated from its immutable snapshot, never promoted.
        expect(await readdir(join(profilesRoot, 'revisions'))).toHaveLength(2)
        expect(ledger.some(row => row.payload.entry?.reasonCodes.includes('R3'))).toBe(true)
      }
    },
  })
}, 75_000)

it.each(['ALAIRA_TEST_INVALID_DOCKER', 'ALAIRA_TEST_INVALID_GIT', 'ALAIRA_TEST_DISABLED'])(
  'keeps %s from dispatching model work through Loader', async (flag) => {
    const result = await runLoaderSmoke({
      label: `Alaira Loader ${flag}`, tempDirPrefix: 'alaira-loader-denied-', binScript, libBinScript: binScript,
      configPath, tsconfigPath, sourceImport: 'tsx/esm', expectedExitCode: 1,
      env: { [flag]: '1', DSH_TELEMETRY: 'off' },
      inspect: async (cwd) => {
        await expect(access(join(cwd, 'requests.jsonl'))).rejects.toThrow()
        await expect(access(join(cwd, 'ledger.sqlite'))).rejects.toThrow()
      },
    })
    const diagnostic = flag === 'ALAIRA_TEST_DISABLED' ? 'self-improving-disabled'
      : flag === 'ALAIRA_TEST_INVALID_DOCKER' ? '$.evaluationDocker' : 'executable path must be absolute'
    expect(result.stderr).toContain(diagnostic)
  }, 45_000,
)

it('fails real Loader startup when a kernel file differs from the host-pinned digest', async () => {
  const result = await runLoaderSmoke({
    label: 'Alaira Loader kernel integrity', tempDirPrefix: 'alaira-loader-integrity-', binScript, libBinScript: binScript,
    configPath, tsconfigPath, sourceImport: 'tsx/esm', expectedExitCode: 1,
    env: { ALAIRA_TEST_TAMPER_KERNEL: '1', DSH_TELEMETRY: 'off' },
    inspect: async (cwd) => {
      await expect(access(join(cwd, 'requests.jsonl'))).rejects.toThrow()
      await expect(access(join(cwd, 'ledger.sqlite'))).rejects.toThrow()
    },
  })
  expect(result.stderr).toContain('kernel integrity mismatch: kernel/immutable.txt')
}, 45_000)

it('verifies pinned runtime artifacts from the host root through Loader before dispatch', async () => {
  const result = await runLoaderSmoke({
    label: 'Alaira Loader pinned kernel artifacts', tempDirPrefix: 'alaira-loader-pinned-integrity-', binScript, libBinScript: binScript,
    configPath, tsconfigPath, sourceImport: 'tsx/esm', expectedExitCode: 1,
    env: {
      ALAIRA_TEST_DEFAULT_KERNEL_ROOT: '1', ALAIRA_KERNEL_INTEGRITY_ROOT: repoRoot,
      ALAIRA_TEST_DISABLED: '1', DSH_TELEMETRY: 'off',
    },
    inspect: async (cwd) => {
      await expect(access(join(cwd, 'requests.jsonl'))).rejects.toThrow()
      await expect(access(join(cwd, 'ledger.sqlite'))).rejects.toThrow()
    },
  })
  expect(result.stderr).toContain('self-improving-disabled')
  expect(result.stderr).not.toContain('kernel integrity mismatch')
}, 45_000)

it('loads a complete Docker pair through the real Loader while self-improving stays disabled', async () => {
  const result = await runLoaderSmoke({
    label: 'Alaira Loader Docker configuration', tempDirPrefix: 'alaira-loader-docker-config-', binScript, libBinScript: binScript,
    configPath, tsconfigPath, sourceImport: 'tsx/esm', expectedExitCode: 1,
    env: {
      ALAIRA_TEST_DISABLED: '1', ALAIRA_EVAL_DOCKER: process.execPath,
      ALAIRA_EVAL_IMAGE: `sha256:${'b'.repeat(64)}`, DSH_TELEMETRY: 'off',
    },
    inspect: async (cwd) => {
      await expect(access(join(cwd, 'requests.jsonl'))).rejects.toThrow()
      await expect(access(join(cwd, 'ledger.sqlite'))).rejects.toThrow()
    },
  })
  expect(result.stderr).toContain('self-improving-disabled')
  expect(result.stderr).not.toContain('evaluationDocker')
}, 45_000)

it.each(['docker executable', 'image ID'] as const)('rejects an incomplete Docker pair (%s) before dispatch', async (missing) => {
  const result = await runLoaderSmoke({
    label: `Alaira Loader incomplete Docker pair ${missing}`, tempDirPrefix: 'alaira-loader-docker-incomplete-',
    binScript, libBinScript: binScript, configPath, tsconfigPath, sourceImport: 'tsx/esm', expectedExitCode: 1,
    env: {
      ALAIRA_TEST_DISABLED: '1',
      ...(missing === 'docker executable' ? { ALAIRA_EVAL_IMAGE: `sha256:${'c'.repeat(64)}` } : { ALAIRA_EVAL_DOCKER: process.execPath }),
      DSH_TELEMETRY: 'off',
    },
    inspect: async (cwd) => {
      await expect(access(join(cwd, 'requests.jsonl'))).rejects.toThrow()
      await expect(access(join(cwd, 'ledger.sqlite'))).rejects.toThrow()
    },
  })
  expect(result.stderr).toContain('evaluationDocker')
}, 45_000)

it.each(['before-rollback-pointer', 'after-rollback-pointer'])(
  'finishes durable rollback after a native crash %s without model work or duplicate records', async (phase) => {
    const prefix = join(tmpdir(), 'alaira-loader-rollback-')
    const cwd = await mkdtemp(prefix)
    onTestFinished(async () => {
      if (!cwd.startsWith(prefix)) throw new Error('Refusing cleanup outside owned rollback fixture')
      await rm(cwd, { recursive: true, force: true })
    })
    const options = {
      label: `Alaira rollback ${phase}`, cwd, binScript, libBinScript: binScript, configPath, tsconfigPath,
      sourceImport: 'tsx/esm' as const, processTimeoutMs: 60_000,
    }
    const env = { ALAIRA_TEST_ABLATION: 'C4', DSH_WORKSPACE_ROOT: undefined, DSH_TELEMETRY: 'off' }
    await runLoaderSmoke({
      ...options, expectedExitCode: 86, env: { ...env, ALAIRA_TEST_CRASH: phase, ALAIRA_TEST_REQUEST_ROLLBACK: '1' },
    })
    const before = records(join(cwd, 'ledger.sqlite'), 'experiment_records')
    expect(before).toHaveLength(3)
    const rollback = before.at(-1)?.payload.entry
    expect(rollback?.decision).toBe('rollback')
    expect(rollback?.reasonCodes).toEqual(['test-requested-rollback'])
    const transition = rollback?.transition
    if (!transition) throw new Error('Missing durable rollback target')
    const requestsBefore = await readFile(join(cwd, 'requests.jsonl'), 'utf8')
    const restart = {
      ...options, env: { ...env, ALAIRA_TEST_RESTART: '1', ALAIRA_TEST_CRASH: undefined, ALAIRA_TEST_REQUEST_ROLLBACK: undefined },
    }
    const resumed = await runLoaderSmoke(restart)
    expect(JSON.parse(resumed.stdout)).toMatchObject({ stopReason: 'rolled_back', roundsCompleted: 0 })
    expect(await readFile(join(cwd, 'requests.jsonl'), 'utf8')).toBe(requestsBefore)
    expect(records(join(cwd, 'ledger.sqlite'), 'experiment_records')).toEqual(before)
    const pointers = await readdir(join(cwd, 'profiles/pointers'))
    const pointer = JSON.parse(await readFile(join(cwd, 'profiles/pointers', pointers[0] ?? ''), 'utf8')) as {
      profileDigest: string
      markDigest?: string
      revertDigest?: string
    }
    expect(pointer.profileDigest).toBe(transition.toProfileDigest)
    expect(pointer.profileDigest).not.toBe(transition.fromProfileDigest)
    expect(pointer.markDigest).toBe(transition.toMarkDigest)
    expect(pointer.revertDigest).toBeUndefined()
    const journalBefore = records(join(cwd, 'journal.sqlite'), 'journal_steps')
    await runLoaderSmoke(restart)
    expect(records(join(cwd, 'journal.sqlite'), 'journal_steps')).toEqual(journalBefore)
    expect(records(join(cwd, 'ledger.sqlite'), 'experiment_records')).toEqual(before)
    expect(await readFile(join(cwd, 'requests.jsonl'), 'utf8')).toBe(requestsBefore)
  }, 150_000,
)

it.each(['between-accept-mark', 'before-pointer', 'after-pointer'])(
  'recovers a native crash %s without repeating model work or changing the rollback target', async (phase) => {
    const prefix = join(tmpdir(), 'alaira-loader-crash-')
    const cwd = await mkdtemp(prefix)
    onTestFinished(async () => {
      if (!cwd.startsWith(prefix)) throw new Error('Refusing cleanup outside owned Loader fixture')
      await rm(cwd, { recursive: true, force: true })
    })
    const options = {
      label: `Alaira native crash ${phase}`, cwd, binScript, libBinScript: binScript, configPath, tsconfigPath,
      sourceImport: 'tsx/esm' as const, processTimeoutMs: 60_000,
    }
    const env = { ALAIRA_TEST_ABLATION: 'C4', DSH_WORKSPACE_ROOT: undefined, DSH_TELEMETRY: 'off' }
    await runLoaderSmoke({ ...options, expectedExitCode: 86, env: { ...env, ALAIRA_TEST_CRASH: phase } })
    const before = records(join(cwd, 'ledger.sqlite'), 'experiment_records')
    expect(before).toHaveLength(phase === 'between-accept-mark' ? 0 : 2)
    const mark = before.find(row => row.payload.kind === 'verification-mark')?.payload.mark
    if (phase !== 'between-accept-mark') expect(mark?.gateVersion).toBe('gamma-3')
    const revisionFiles = await readdir(join(cwd, 'profiles/revisions'))
    const revisions = await Promise.all(revisionFiles.map(async file =>
      JSON.parse(await readFile(join(cwd, 'profiles/revisions', file), 'utf8')) as { revision: number; digest: string }))
    const baseline = revisions.find(profile => profile.revision === 1)
    if (!baseline) throw new Error('Missing archived baseline')
    const requestsBefore = await readFile(join(cwd, 'requests.jsonl'), 'utf8')
    if (phase !== 'after-pointer') {
      const denied = await runLoaderSmoke({
        ...options, expectedExitCode: 1,
        env: { ...env, ALAIRA_TEST_ABLATION: 'normal', ALAIRA_TEST_RESTART: '1', ALAIRA_TEST_CRASH: undefined },
      })
      expect(denied.stderr).toContain('configured policy, suite or driver changed')
      expect(await readFile(join(cwd, 'requests.jsonl'), 'utf8')).toBe(requestsBefore)
      expect(records(join(cwd, 'ledger.sqlite'), 'experiment_records')).toEqual(before)
    }
    const result = await runLoaderSmoke({ ...options, env: { ...env, ALAIRA_TEST_RESTART: '1', ALAIRA_TEST_CRASH: undefined } })
    expect(JSON.parse(result.stdout)).toMatchObject({ roundsCompleted: 1, summaries: [{ decision: 'promoted' }] })
    expect(await readFile(join(cwd, 'requests.jsonl'), 'utf8')).toBe(requestsBefore)
    const after = records(join(cwd, 'ledger.sqlite'), 'experiment_records')
    expect(after).toHaveLength(2)
    if (phase !== 'between-accept-mark') expect(after).toEqual(before)
    const recoveredMark = after.find(row => row.payload.kind === 'verification-mark')?.payload.mark
    expect(recoveredMark?.gateVersion).toBe('gamma-3')
    const pointers = await readdir(join(cwd, 'profiles/pointers'))
    const pointer = JSON.parse(await readFile(join(cwd, 'profiles/pointers', pointers[0] ?? ''), 'utf8')) as {
      profileDigest: string
      markDigest: string
      revertDigest: string
    }
    expect(pointer.profileDigest).toBe(recoveredMark?.artifactDigest)
    expect(pointer.markDigest).toMatch(/^[a-f0-9]{64}$/)
    expect(pointer.revertDigest).toMatch(/^[a-f0-9]{64}$/)
    expect(pointer.revertDigest).toBe(baseline.digest)
    expect(await readFile(join(cwd, 'userland/prompts/base.txt'), 'utf8')).toBe('AUTHORING_BASE\n')
    expect(records(join(cwd, 'journal.sqlite'), 'journal_steps').filter(row => row.step === 'promote')).toHaveLength(1)
  }, 150_000,
)
