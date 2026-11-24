/** ADR-D4: launcher configuration, GPU lock and commands. */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from '../harness.ts'
import { parseLauncherConfig } from '../../src/launcher/config.ts'
import { acquireGpuLock, GpuLockError } from '../../src/launcher/gpu-lock.ts'
import { main } from '../../src/launcher/main.ts'
import { runCampaignFromConfig } from '../../src/launcher/compose.ts'
import { profileContains, ScriptedTaskEvaluator } from '../contracts/doubles.ts'
import { parseEventLog, reconstructRounds } from '../../src/events/log.ts'
import { REPORT_SECTIONS } from '../../src/events/report.ts'

function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'alaira-launcher-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function config(dir: string, patch: Record<string, unknown> = {}) {
  return {
    version: 1, campaignId: 'h3-pilot',
    roots: { evaluator: join(dir, 'evaluator'), proposer: join(dir, 'proposer') },
    host: { kind: 'dsh-sdk', command: join(dir, 'dsh') },
    model: { provider: 'local', model: 'qwen2.5-coder-7b' },
    gpu: { vendor: 'nvidia', allowFallback: false, lockPath: join(dir, 'gpu.lock') },
    loop: { maxRounds: 3, candidateCount: 2, tauPar: 2 },
    gate: { rho: 0.1 },
    ...patch,
  }
}

function write(dir: string, value: unknown): string {
  const path = join(dir, 'alaira.json')
  writeFileSync(path, JSON.stringify(value))
  return path
}

it('accepts a valid config with self-improvement off by default', async () => {
  const dir = temp()
  expect(parseLauncherConfig(JSON.stringify(config(dir))).enabled).toBe(undefined)
  const result = await main(['validate', write(dir, config(dir))])
  expect(result.code).toBe(0)
  expect(result.lines[0]).toContain('self-improvement off')
})

it('rejects GPU fallback, telemetry, unknown keys and relative paths', async () => {
  const dir = temp()
  for (const bad of [
    config(dir, { gpu: { vendor: 'nvidia', allowFallback: true, lockPath: join(dir, 'gpu.lock') } }),
    config(dir, { telemetry: { enabled: true } }),
    config(dir, { extra: 1 }),
    config(dir, { roots: { evaluator: 'evaluator', proposer: join(dir, 'p') } }),
  ]) {
    const result = await main(['validate', write(dir, bad)])
    expect(result.code).toBe(1)
    expect(result.lines[0]).toContain('config:')
  }
})

it('rejects overlapping evaluator and proposer roots', async () => {
  const dir = temp()
  const result = await main(['validate', write(dir, config(dir, { roots: { evaluator: dir, proposer: join(dir, 'p') } }))])
  expect(result.code).toBe(1)
  expect(result.lines[0]).toContain('overlap')
})

it('plans without side effects and refuses run', async () => {
  const dir = temp()
  const path = write(dir, config(dir, { events: { jsonl: true } }))
  const result = await main(['plan', path])
  expect(result.code).toBe(0)
  const plan = JSON.parse(result.lines[0]!)
  expect(plan.events).toContain('events.jsonl')
  expect(plan.gpuLock.held).toBe(false)
  expect(existsSync(join(dir, 'evaluator'))).toBe(false)
  expect((await main(['run', path])).code).toBe(1)
  expect((await main([])).code).toBe(2)
})

it('GPU lock is exclusive, names its holder and replaces a stale lock', () => {
  const dir = temp()
  const path = join(dir, 'gpu.lock')
  const first = acquireGpuLock(path, 'campaign h3-pilot')
  let error: unknown
  try { acquireGpuLock(path, 'product') } catch (caught) { error = caught }
  expect(error instanceof GpuLockError).toBe(true)
  expect((error as GpuLockError).holder?.purpose).toBe('campaign h3-pilot')
  const stolen = acquireGpuLock(path, 'after crash', () => false)
  expect(stolen.owner.purpose).toBe('after crash')
  first.release()
  expect(existsSync(path)).toBe(true)
  stolen.release()
  expect(existsSync(path)).toBe(false)
})

it('bin/alaira.ts runs as a separate process', () => {
  const dir = temp()
  const bin = fileURLToPath(new URL('../../bin/alaira.ts', import.meta.url))
  const result = spawnSync(process.execPath, ['--experimental-transform-types', '--no-warnings', bin, 'validate', write(dir, config(dir))], { encoding: 'utf8' })
  expect(result.status).toBe(0)
  expect(result.stdout).toContain('ok: h3-pilot')
})

// ADR-D4: a campaign with test doubles runs end to end from the launcher, in its own process.
const fixtures = fileURLToPath(new URL('../fixtures/launcher/', import.meta.url))
function runConfig(dir: string) {
  return config(dir, {
    enabled: true,
    host: { kind: 'dsh-sdk', command: join(fixtures, 'scripted-runtime.mjs') },
    loop: { maxRounds: 1, candidateCount: 2, tauPar: 1 },
    events: { jsonl: true },
    run: {
      goal: 'make status tasks pass', catalogDirectory: join(fixtures, 'catalog'), partitionSeed: 'launcher-seed', repetitions: 1,
      harnessProfile: join(fixtures, 'harness-profile.json'), baseProfileDirectory: join(fixtures, 'base'),
      identity: { driverId: 'scripted-driver', modelId: 'scripted-model' }, markActor: 'alaira-launcher',
      proposer: { kind: 'scripted', patchesFile: join(fixtures, 'patches.json') },
    },
  })
}

it('alaira run (bin, SDK evaluator over a scripted runtime) promotes the fixing candidate in its own process', async () => {
  const dir = temp()
  const bin = fileURLToPath(new URL('../../bin/alaira.ts', import.meta.url))
  const log = join(dir, 'runtime.log')
  const result = spawnSync(process.execPath, ['--experimental-transform-types', '--no-warnings', bin, 'run', write(dir, runConfig(dir))],
    { encoding: 'utf8', env: { ...process.env, SCRIPTED_RUNTIME_LOG: log } })
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
  const output = JSON.parse(result.stdout) as { stopReason: string, profileBefore: string, profileAfter: string, events: string, report: string }
  // Delegation is disabled by the evaluation overlay (H2.4), so the root usage is the complete cost and rounds run.
  expect(output.stopReason).toBe('max_rounds')
  expect(output.profileAfter).not.toBe(output.profileBefore)
  const rounds = reconstructRounds(parseEventLog(readFileSync(output.events, 'utf8')))
  expect(rounds.map(round => round.problems)).toEqual([[]])
  expect(rounds[0]!.candidates.map(candidate => candidate.decision)).toEqual(['accept', 'reject'])
  const report = readFileSync(output.report, 'utf8')
  for (const [index, title] of REPORT_SECTIONS.entries()) expect(report).toContain(`## ${index + 1}. ${title}`)
  expect(report).toContain('max_rounds')
  expect(report).not.toContain('observación(es) de costo incompleto')
  const manifest = JSON.parse(readFileSync(join(dir, 'evaluator', 'campaigns', 'h3-pilot', 'manifest.json'), 'utf8'))
  expect(manifest.tasks.partitionSeed).toBe('launcher-seed')
  expect(readFileSync(log, 'utf8').trim().length > 0).toBe(true)
  expect(existsSync(join(dir, 'gpu.lock'))).toBe(false)
})

it('alaira run with a metered test-double evaluator promotes the fixing candidate and rejects the other', async () => {
  const dir = temp()
  const evaluator = new ScriptedTaskEvaluator({
    label: 'launcher', respond: (_definition, patches) => ({ text: profileContains(patches, 'answer-ok') ? '{"status":"ok"}' : '{"status":"pending"}' }),
  })
  const output = await runCampaignFromConfig(parseLauncherConfig(JSON.stringify(runConfig(dir))), { evaluator })
  expect(output.result.stopReason).toBe('max_rounds')
  expect(output.profileAfter).not.toBe(output.profileBefore)
  const rounds = reconstructRounds(parseEventLog(readFileSync(output.eventsPath, 'utf8')))
  expect(rounds.map(round => round.problems)).toEqual([[]])
  expect(rounds[0]!.candidates.map(candidate => candidate.decision)).toEqual(['accept', 'reject'])
  expect(rounds[0]!.promotion).toEqual({ prepared: true, committed: true })
  const report = readFileSync(output.reportPath, 'utf8')
  for (const [index, title] of REPORT_SECTIONS.entries()) expect(report).toContain(`## ${index + 1}. ${title}`)
  expect(report).toContain('Status tasks pass')
  expect(readdirSync(join(dir, 'proposer', 'h3-pilot'))).toEqual(['repo'])
  expect(existsSync(join(dir, 'gpu.lock'))).toBe(false)
})

it('alaira run refuses when self-improvement is off or the GPU is taken', async () => {
  const dir = temp()
  const off = await main(['run', write(dir, { ...runConfig(dir), enabled: false })])
  expect(off.code).toBe(1)
  expect(off.lines[0]).toContain('self-improvement is off')
  const held = acquireGpuLock(join(dir, 'gpu.lock'), 'product')
  try {
    const busy = await main(['run', write(dir, runConfig(dir))])
    expect(busy.code).toBe(1)
    expect(busy.lines[0]).toContain('GPU in use')
  } finally { held.release() }
})
