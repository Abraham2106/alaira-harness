import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildExecutionPlan } from '../src/execution-plan.ts'

const prereg = readFileSync(resolve(process.cwd(), 'alaira/archivo/planificacion/evidencias/G4-preregistration-2026-11-12.json'))
const sha = (await import('node:crypto')).createHash('sha256').update(prereg).digest('hex')
const amendment = { version: 1, preregistrationSha256: sha, campaign: 'pilot', proposerTemperature: 0.7, evaluationSeeds: ['eval-a', 'eval-b'], models: {
  local: { family: 'local', driverId: 'local', modelId: 'local-model', fingerprint: 'c8af2b8aea10a690a1d9491db744a9446660173cb38fc489612b556615a69612' },
  api: { family: 'api', driverId: 'openrouter', modelId: 'vendor/model:free', fingerprint: 'b'.repeat(64) },
  externalProposer: { family: 'api', driverId: 'openrouter', modelId: 'vendor/other:free', fingerprint: 'c'.repeat(64) },
} }
const bytes = (value: unknown) => Buffer.from(JSON.stringify(value))
describe('execution plan', () => {
  it('expands conditions, independent proposer seeds, manual sessions and paired inputs without executing them', () => {
    const plan = buildExecutionPlan(prereg, bytes(amendment))
    expect(plan.runs).toHaveLength(47)
    const c2 = plan.runs.filter(r => r.condition.id === 'C2' && r.model.family === 'local')
    if (!c2[0]) throw new Error('Missing C2 run')
    expect(new Set(c2.map(r => r.proposerSeed)).size).toBe(3)
    expect(new Set(c2.map(r => r.profileNamespace)).size).toBe(3)
    expect(c2[0].host).toMatchObject({ enabled: true, proposerTemperature: 0.7, repetitions: 2 })
    expect(plan.runs.filter(r => r.condition.id === 'C7')).toHaveLength(3)
    const shared = plan.runs.filter(r => r.condition.id === 'C6' && r.condition.lineageScope === 'shared-across-drivers')
    expect(new Set(shared.map(r => r.profileNamespace)).size).toBe(3)
    expect(new Set(plan.runs.map(r => r.id)).size).toBe(plan.runs.length)
    expect(plan.runs.every(r => r.evaluationSeeds.join(',') === 'eval-a,eval-b')).toBe(true)
  })
  it('rejects changed preregistration, duplicate seeds and paid or unpinned models', () => {
    expect(() => buildExecutionPlan(Buffer.concat([prereg, Buffer.from(' ')]), bytes(amendment))).toThrow('historical preregistration')
    expect(() => buildExecutionPlan(prereg, bytes({ ...amendment, evaluationSeeds: ['x', 'x'] }))).toThrow('evaluation seeds')
    expect(() => buildExecutionPlan(prereg, bytes({ ...amendment, models: { ...amendment.models, api: { ...amendment.models.api, modelId: 'paid/model' } } }))).toThrow('free models')
  })
})

it('admits complete paired observations and rejects omitted, duplicated or mismatched identities', async () => {
  const { pairStudyReceipts, validateStudyReceipt } = await import('../src/study-receipts.ts')
  const plan = buildExecutionPlan(prereg, bytes(amendment))
  const makeReceipt = (run: typeof plan.runs[number]) => ({ kind: 'unverified-observations' as const, planAmendmentSha256: plan.amendmentSha256, runId: run.id, profileNamespace: run.profileNamespace, modelFingerprint: run.model.fingerprint, ...(run.proposerSeed ? { proposerSeed: run.proposerSeed } : {}), journalSha256: 'e'.repeat(64), totalTokens: null, observations: (['heldIn', 'heldOut', 'sealed'] as const).flatMap(partition => run.partitions[partition].flatMap(taskId => Array.from({ length: run.repetitions }, (_, index) => run.evaluationSeeds.map(evaluationSeed => ({ partition, taskId, repetition: index + 1, evaluationSeed, passed: false }))).flat())) })
  const baseline = makeReceipt(plan.runs.find(r => r.condition.id === 'C0' && r.model.family === 'local')!)
  const treatment = makeReceipt(plan.runs.find(r => r.condition.id === 'C2' && r.model.family === 'local')!)
  expect(pairStudyReceipts(plan, baseline, treatment)).toHaveLength(24)
  expect(() => validateStudyReceipt(plan, { ...treatment, observations: treatment.observations.slice(1) })).toThrow('Incomplete')
  const duplicate = treatment.observations[1]
  if (!duplicate) throw new Error('Missing paired observation')
  expect(() => validateStudyReceipt(plan, { ...treatment, observations: [...treatment.observations.slice(1), duplicate] })).toThrow('duplicate')
  expect(() => validateStudyReceipt(plan, { ...treatment, proposerSeed: 'wrong' })).toThrow('identity')
})

it('CLI lists frozen runs and refuses an unimplemented transfer before any model access', async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { spawnSync } = await import('node:child_process')
  const root = mkdtempSync(join(tmpdir(), 'protocol-cli-'))
  try {
    const file = join(root, 'amendment.json'); writeFileSync(file, bytes(amendment))
    const preregPath = resolve(process.cwd(), 'alaira/archivo/planificacion/evidencias/G4-preregistration-2026-11-12.json')
    const cli = [resolve('node_modules/tsx/dist/cli.mjs'), resolve('scripts/alaira-protocol-run.ts'), '--preregistration', preregPath, '--amendment', file]
    const listed = spawnSync(process.execPath, [...cli, '--list'], { encoding:'utf8' })
    expect(listed.status).toBe(0)
    const plan = JSON.parse(listed.stdout)
    const transfer = plan.runs.find((r: { condition: { id: string } }) => r.condition.id === 'C6')
    const denied = spawnSync(process.execPath, [...cli, '--run', transfer.id, '--model', join(root,'absent.gguf'), '--runtime', join(root,'runtime'), '--home', join(root,'home'), '--evaluation-config', join(root,'config.json')], { encoding:'utf8' })
    expect(denied.status).toBe(1)
    expect(denied.stderr).toContain('Unsupported condition or driver')
  } finally { rmSync(root, { recursive:true, force:true }) }
}, 30_000)
