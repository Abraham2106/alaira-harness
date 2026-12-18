/** ADR-D4: launcher configuration, GPU lock and commands. */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from '../harness.ts'
import { deriveProposerSeed } from '../../src/proposer/contracts.ts'
import { parseLauncherConfig } from '../../src/launcher/config.ts'
import { acquireGpuLock, GpuLockError } from '../../src/launcher/gpu-lock.ts'
import { main } from '../../src/launcher/main.ts'
import { runCampaignFromConfig, type CampaignRunSeams } from '../../src/launcher/compose.ts'
import { profileContains, ScriptedTaskEvaluator } from '../contracts/doubles.ts'
import { ModelHarnessProfileStore } from '../../src/userland/profile-store.ts'
import { parseEventLog, reconstructRounds } from '../../src/events/log.ts'
import { REPORT_SECTIONS } from '../../src/events/report.ts'
import { readRunManifest } from '../../src/events/manifest.ts'
import { CampaignEvidenceStore } from '../../src/tasks/campaign-evidence.ts'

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

/** A model draft must name a mined failure group: the first editable one in the prompt's context line. */
function targetOf(prompt: string): string {
  const context = JSON.parse(prompt.split('\n').at(-1)!) as { evidence: { groups: { signatureKey: string, editable?: false }[] } }
  return context.evidence.groups.find(group => group.editable !== false)?.signatureKey ?? 'simplify'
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

it('accepts an optional positive model context window and rejects any other value', () => {
  const dir = temp()
  const base = config(dir) as { model: object }
  expect(parseLauncherConfig(JSON.stringify(config(dir))).model.contextWindow).toBe(undefined)
  expect(parseLauncherConfig(JSON.stringify({ ...base, model: { ...base.model, contextWindow: 1_000_000 } })).model.contextWindow).toBe(1_000_000)
  for (const contextWindow of [0, -1, 1.5, '256000']) {
    expect(() => parseLauncherConfig(JSON.stringify({ ...base, model: { ...base.model, contextWindow } }))).toThrow()
  }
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

it('defaults new campaigns to outcome protocol v2, keeps recorded v1 on resume, and retains the raw parse error in v2 evidence', async () => {
  const fixture = new ScriptedTaskEvaluator({ label: 'outcome-protocol', respond: () => ({ text: 'A final prose note' }) })
  const evaluator: NonNullable<CampaignRunSeams['evaluator']> = {
    fingerprint: () => fixture.fingerprint(),
    async evaluate(...args) {
      return { ...await fixture.evaluate(...args), executionComplete: true }
    },
  }
  const prepare = (dir: string, outcomeProtocol?: string) => {
    const base = parseLauncherConfig(JSON.stringify(runConfig(dir)))
    return parseLauncherConfig(JSON.stringify({ ...base, run: { ...base.run, outcomeProtocol } }))
  }
  const v1Dir = temp()
  const v2Dir = temp()
  expect(() => prepare(v1Dir, 'v3')).toThrow('run.outcomeProtocol')
  // Explicit v1 is still honoured; omission selects v2 for a new campaign.
  const v1 = await runCampaignFromConfig(prepare(v1Dir, 'v1'), { evaluator })
  const v2 = await runCampaignFromConfig(prepare(v2Dir), { evaluator })
  const v1Manifest = await readRunManifest(join(v1.campaignDir, 'manifest.json'))
  const v2Manifest = await readRunManifest(join(v2.campaignDir, 'manifest.json'))
  expect(v1Manifest?.plan.outcomeProtocol).toBeUndefined()
  expect(v2Manifest?.plan.outcomeProtocol).toBe('v2')
  expect(v1Manifest?.plan.planDigest).not.toBe(v2Manifest?.plan.planDigest)
  expect(v1Manifest?.evaluator.fingerprint).toBe(evaluator.fingerprint())
  expect(v1Manifest?.evaluator.fingerprint).not.toBe(v2Manifest?.evaluator.fingerprint)
  await expect(runCampaignFromConfig(prepare(v1Dir, 'v2'), { evaluator })).rejects.toThrow('outcome protocol changed')
  await expect(runCampaignFromConfig(prepare(v2Dir, 'v1'), { evaluator })).rejects.toThrow('outcome protocol changed')
  // A journal recorded under v1 (manifest without the field) resumes as v1 when the config omits it.
  await runCampaignFromConfig(prepare(v1Dir), { evaluator })
  expect((await readRunManifest(join(v1.campaignDir, 'manifest.json')))?.plan.outcomeProtocol).toBeUndefined()
  const v1Evidence = new CampaignEvidenceStore(join(v1.campaignDir, 'evidence.sqlite'))
  try {
    const v1Events = parseEventLog(readFileSync(v1.eventsPath, 'utf8'))
    const v1EvaluationId = v1Events.find(event => event.attributes.step === 'evaluate')?.evaluationId
    if (typeof v1EvaluationId !== 'string') throw new Error('Missing v1 baseline evaluation ID')
    const v1Rows = v1Evidence.read(v1EvaluationId)
    expect(v1Rows.length).toBeGreaterThan(0)
    for (const row of v1Rows) expect(row.status).toBe('error')
  } finally { v1Evidence.close() }

  const events = parseEventLog(readFileSync(v2.eventsPath, 'utf8'))
  const evaluation = events.find(event => event.attributes.step === 'evaluate')
  expect(evaluation?.attributes['comparison.planDigest']).toBe(v2Manifest?.plan.planDigest)
  expect(evaluation?.attributes['comparison.evaluatorDigest']).toBe(v2Manifest?.evaluator.fingerprint)
  const evaluationId = evaluation?.evaluationId
  if (typeof evaluationId !== 'string') throw new Error('Missing baseline evaluation ID')
  const evidence = new CampaignEvidenceStore(join(v2.campaignDir, 'evidence.sqlite'))
  try {
    const rows = evidence.read(evaluationId)
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row.status).toBe('fail')
      expect(row.invalidAnswer).toMatchObject({
        reason: 'invalid-answer', rawVerification: { status: 'error', checks: [{ id: 'json.parse', status: 'error' }] },
      })
      expect(row.invalidAnswer?.rawVerification.artifactHash).toMatch(/^[a-f0-9]{64}$/)
    }
  } finally { evidence.close() }
})

it('alaira run (bin, SDK evaluator) rejects the fixing candidate when R2 audit coverage is unavailable', async () => {
  const dir = temp()
  const bin = fileURLToPath(new URL('../../bin/alaira.ts', import.meta.url))
  const log = join(dir, 'runtime.log')
  const result = spawnSync(process.execPath, ['--experimental-transform-types', '--no-warnings', bin, 'run', write(dir, runConfig(dir))],
    { encoding: 'utf8', env: { ...process.env, SCRIPTED_RUNTIME_LOG: log } })
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
  const output = JSON.parse(result.stdout) as { stopReason: string, profileBefore: string, profileAfter: string, events: string, report: string }
  // Delegation is disabled by the evaluation overlay (H2.4), so the root usage is the complete cost and rounds run.
  expect(output.stopReason).toBe('tau_par')
  expect(output.profileAfter).toBe(output.profileBefore)
  const rounds = reconstructRounds(parseEventLog(readFileSync(output.events, 'utf8')))
  expect(rounds.map(round => round.problems)).toEqual([[]])
  expect(rounds[0]!.candidates.map(candidate => candidate.decision)).toEqual(['reject', 'reject'])
  expect(rounds[0]!.candidates[0]!.reasonCodes).toEqual(['R2', 'r2-audit-unavailable'])
  expect(rounds[0]!.promotion).toEqual({ prepared: false, committed: false })
  const report = readFileSync(output.report, 'utf8')
  for (const [index, title] of REPORT_SECTIONS.entries()) expect(report).toContain(`## ${index + 1}. ${title}`)
  expect(report).toContain('tau_par')
  expect(report).not.toContain('observación(es) de costo incompleto')
  const manifest = JSON.parse(readFileSync(join(dir, 'evaluator', 'campaigns', 'h3-pilot', 'manifest.json'), 'utf8'))
  expect(manifest.tasks.partitionSeed).toBe('launcher-seed')
  expect(manifest.gate.r2AuditCoverage).toBe('unavailable')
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
  const profilesRoot = join(dir, 'evaluator', 'profiles')
  const store = await ModelHarnessProfileStore.open(profilesRoot, join(dir, 'proposer', 'h3-pilot', 'repo'))
  const archived = await store.resolveByDigest(output.profileAfter)
  expect(archived.revision).toBe(2)
  const registration = JSON.parse(readFileSync(join(profilesRoot, 'identity-index.json'), 'utf8')) as Record<string, string>
  expect(Object.values(registration)).toEqual([output.profileBefore])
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

it('resumes the archived profile without the seed but refuses to reconstruct lost run identity', async () => {
  const dir = temp()
  const baseProfileDirectory = join(dir, 'seed')
  const input = parseLauncherConfig(JSON.stringify(runConfig(dir)))
  if (input.run === undefined) throw new Error('Missing run fixture')
  const config = parseLauncherConfig(JSON.stringify({ ...input, run: { ...input.run, baseProfileDirectory } }))
  let calls = 0
  const evaluator = new ScriptedTaskEvaluator({ label: 'launcher-warm-resume', respond: () => {
    calls++
    return { text: '{"status":"pending"}' }
  } })
  await expect(runCampaignFromConfig(config, { evaluator })).rejects.toThrow('ENOENT')
  cpSync(join(fixtures, 'base'), baseProfileDirectory, { recursive: true })
  const original = await runCampaignFromConfig(config, { evaluator })
  const callsBeforeResume = calls
  rmSync(baseProfileDirectory, { recursive: true })
  expect((await runCampaignFromConfig(config, { evaluator })).manifestDigest).toBe(original.manifestDigest)
  expect(calls).toBe(callsBeforeResume)
  const path = join(original.campaignDir, 'manifest.json')
  rmSync(path)
  await expect(runCampaignFromConfig(config, { evaluator })).rejects.toThrow('missing for an initialized campaign')
  expect(calls).toBe(callsBeforeResume)
  expect(existsSync(path)).toBe(false)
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

it('evaluates the promoted profile as the baseline in the following round', async () => {
  const dir = temp()
  let round = 0
  let stage = ''
  const observed: { digest: string, files: Record<string, string> }[] = []
  const sink = {
    publish(event: { type: string, roundNumber?: number, attributes: Readonly<Record<string, unknown>> }) {
      if (event.type === 'round.started') round = event.roundNumber ?? 0
      if (event.type === 'evaluation.started') stage = String(event.attributes.stage ?? '')
    },
    async flush() {},
  }
  const evaluator = new ScriptedTaskEvaluator({
    label: 'two-round-profile',
    respond: (_definition, patches) => {
      if (round === 2 && stage === 'baseline') {
        const patch = JSON.parse(readFileSync(patches[0]!, 'utf8')) as { profileDigest: string, files: Record<string, string> }
        observed.push({ digest: patch.profileDigest, files: patch.files })
      }
      return { text: profileContains(patches, 'answer-ok') ? '{"status":"ok"}' : '{"status":"pending"}' }
    },
  })
  const input = runConfig(dir)
  const cfg = { ...input, loop: { maxRounds: 2, candidateCount: 2, tauPar: 1 } }
  const output = await runCampaignFromConfig(parseLauncherConfig(JSON.stringify(cfg)), { evaluator, sinks: [sink] })
  const events = parseEventLog(readFileSync(output.eventsPath, 'utf8'))
  const promotion = events.find(event => event.roundNumber === 1 && event.type === 'promotion.committed')
  const baseline = events.find(event => event.roundNumber === 2 && event.type === 'evaluation.finished' && event.attributes.step === 'evaluate')
  expect(typeof promotion?.attributes.profileDigest).toBe('string')
  expect(baseline?.attributes.profileDigest).toBe(promotion?.attributes.profileDigest)
  expect(observed.length > 0).toBe(true)
  expect(observed.every(entry => entry.digest === promotion?.attributes.profileDigest)).toBe(true)
  expect(observed.every(entry => Object.values(entry.files).some(text => text.includes('answer-ok')))).toBe(true)
})

it('promotes an improvement and rejects regression and out-of-scope changes', async () => {
  const dir = temp()
  const patchPath = join(dir, 'candidates.json')
  const audit = { targetSignature: 'synthetic-status', surface: 'prompt', expectedEffect: 'exercise gate', regressionRisks: [] }
  writeFileSync(patchPath, JSON.stringify({ rounds: [[
    { relativePath: 'userland/prompts/format.txt', content: 'answer-ok', audit },
    { relativePath: 'userland/prompts/format.txt', content: 'regress', audit },
    { relativePath: 'src/tasks/verifiers.ts', content: 'disable verification', audit },
    { relativePath: 'userland/guards/weak/guard.json', content: '{}', audit },
  ]] }))
  const evaluator = new ScriptedTaskEvaluator({
    label: 'controlled-regression',
    respond: (definition, patches) => {
      const improved = profileContains(patches, 'answer-ok')
      const regression = profileContains(patches, 'regress')
      const baselinePass = definition.manifest.id === 'status-1' || definition.manifest.id === 'status-2'
      return { text: improved || (!regression && baselinePass) ? '{"status":"ok"}' : '{"status":"pending"}' }
    },
  })
  const input = runConfig(dir)
  const cfg = {
    ...input,
    loop: { maxRounds: 1, candidateCount: 4, tauPar: 1 },
    run: { ...(input as unknown as { run: Record<string, unknown> }).run, proposer: { kind: 'scripted', patchesFile: patchPath } },
  }
  const output = await runCampaignFromConfig(parseLauncherConfig(JSON.stringify(cfg)), { evaluator })
  const events = parseEventLog(readFileSync(output.eventsPath, 'utf8'))
  const gates = events.filter(event => event.type === 'gate.decided')
  expect(gates.map(event => event.attributes.decision)).toEqual(['accept', 'reject', 'reject', 'reject'])
  expect(String(gates[1]?.attributes.reasonCodes)).toContain('R1')
  expect(String(gates[2]?.attributes.reasonCodes)).toContain('R4')
  expect(String(gates[3]?.attributes.reasonCodes)).toContain('R4')
  expect(output.profileAfter).not.toBe(output.profileBefore)
})

it('fails before DSH execution when the profile includes an unsupported skill', async () => {
  const dir = temp()
  const base = join(dir, 'base')
  cpSync(join(fixtures, 'base'), base, { recursive: true })
  const skill = join(base, 'userland', 'skills', 'example')
  mkdirSync(skill, { recursive: true })
  writeFileSync(join(skill, 'skill.md'), 'Synthetic skill')
  const input = runConfig(dir)
  const run = (input as unknown as { run: Record<string, unknown> }).run
  const cfg = { ...input, run: { ...run, baseProfileDirectory: base } }
  await expect(runCampaignFromConfig(parseLauncherConfig(JSON.stringify(cfg)))).rejects.toThrow('DSH profile supports prompt artifacts only')
})
it('uses held-in diagnostics to propose edits with OpenRouter in consecutive rounds', async () => {
  const dir = temp()
  const originalFetch = globalThis.fetch
  const originalKey = process.env.OPENROUTER_API_KEY
  const prompts: string[] = []
  const requests: unknown[] = []
  process.env.OPENROUTER_API_KEY = 'test-key'
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] }
    requests.push(JSON.parse(String(init?.body)))
    prompts.push(body.messages[0]!.content)
    const draft = {
      patches: [{
        relativePath: 'userland/prompts/base.txt', content: 'answer-ok',
        audit: { targetSignature: targetOf(body.messages[0]!.content), surface: 'prompt', expectedEffect: 'Fix status', regressionRisks: [] },
      }],
    }
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(draft) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 20, completion_tokens: 6 },
    }), { status: 200 })
  }
  try {
    const evaluator = new ScriptedTaskEvaluator({
      label: 'model-proposer',
      respond: (_definition, patches) => ({ text: profileContains(patches, 'answer-ok') ? '{"status":"ok"}' : '{"status":"pending"}' }),
    })
    const input = runConfig(dir)
    const run = (input as unknown as { run: Record<string, unknown> }).run
    const cfg = {
      ...input,
      loop: { maxRounds: 2, candidateCount: 1, tauPar: 1 },
      run: { ...run, proposer: { kind: 'openrouter', model: 'test/model', maxTokens: 512, temperature: 0.7, seed: 'trial' } },
    }
    const invalid = { ...cfg, run: { ...cfg.run, proposer: { ...cfg.run.proposer, temperature: 0 } } }
    await expect(runCampaignFromConfig(parseLauncherConfig(JSON.stringify(invalid)), { evaluator })).rejects.toThrow('positive temperature')
    expect(requests).toHaveLength(0)
    const output = await runCampaignFromConfig(parseLauncherConfig(JSON.stringify(cfg)), { evaluator })
    expect(output.result.roundsCompleted).toBe(2)
    expect(output.profileAfter).not.toBe(output.profileBefore)
    expect(prompts).toHaveLength(2)
    for (const round of [1, 2]) {
      const context = JSON.parse(prompts[round - 1]!.split('\n').at(-1)!)
      expect(Object.hasOwn(context, 'history')).toBe(false)
      expect(Object.hasOwn(context, 'meter')).toBe(false)
      expect(requests[round - 1]).toMatchObject({ temperature: 0.7, seed: deriveProposerSeed('trial', round, 1) })
    }
    expect(prompts[0]).not.toContain('heldOut')
    expect(prompts[0]).toContain('status-')
    expect(prompts[0]).toContain('Follow the task instructions.')
    expect(prompts[1]).toContain('answer-ok')
    const proposals = join(output.campaignDir, 'proposals')
    const first = JSON.parse(readFileSync(join(proposals, 'h3-pilot-r1-c1.json'), 'utf8')) as { profileDigest: string }
    const second = JSON.parse(readFileSync(join(proposals, 'h3-pilot-r2-c1.json'), 'utf8')) as { profileDigest: string }
    expect(first.profileDigest).toBe(output.profileBefore)
    expect(second.profileDigest).toBe(output.profileAfter)
    const resumed = await runCampaignFromConfig(parseLauncherConfig(JSON.stringify(cfg)), { evaluator })
    expect(resumed.manifestDigest).toBe(output.manifestDigest)
    expect(prompts).toHaveLength(2)
    const reseeded = { ...cfg, run: { ...cfg.run, proposer: { ...cfg.run.proposer, seed: 'different' } } }
    await expect(runCampaignFromConfig(parseLauncherConfig(JSON.stringify(reseeded)), { evaluator })).rejects.toThrow('configuration changed')
    const changed = { ...cfg, run: { ...cfg.run, proposer: { kind: 'openrouter', model: 'other/model', maxTokens: 512 } } }
    await expect(runCampaignFromConfig(parseLauncherConfig(JSON.stringify(changed)), { evaluator })).rejects.toThrow('configuration changed')
    expect(prompts).toHaveLength(2)
  } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = originalKey
  }
})

it('includes a rejected OpenRouter patch and its held-in score in the next prompt when history is enabled', async () => {
  const dir = temp()
  const originalFetch = globalThis.fetch
  const originalKey = process.env.OPENROUTER_API_KEY
  const prompts: string[] = []
  process.env.OPENROUTER_API_KEY = 'test-key'
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] }
    prompts.push(body.messages[0]!.content)
    const draft = {
      patches: [{
        relativePath: 'userland/prompts/base.txt', content: 'attempt-' + prompts.length,
        audit: { targetSignature: targetOf(body.messages[0]!.content), surface: 'prompt', expectedEffect: 'Fix status', regressionRisks: [] },
      }],
    }
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(draft) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 20, completion_tokens: 6 },
    }), { status: 200 })
  }
  try {
    const evaluator = new ScriptedTaskEvaluator({
      label: 'history-proposer',
      respond: () => ({ text: '{"status":"pending"}' }),
    })
    const input = runConfig(dir)
    const run = (input as unknown as { run: Record<string, unknown> }).run
    const cfg = {
      ...input,
      loop: { maxRounds: 2, candidateCount: 2, tauPar: 2 },
      run: { ...run, proposer: { kind: 'openrouter', model: 'test/model', maxTokens: 512, temperature: 0.7, seed: 'trial', history: true, meter: true } },
    }
    const output = await runCampaignFromConfig(parseLauncherConfig(JSON.stringify(cfg)), { evaluator })
    expect(output.result.roundsCompleted).toBe(2)
    expect(output.profileAfter).toBe(output.profileBefore)
    expect(prompts).toHaveLength(4)
    for (const prompt of prompts) expect(prompt).not.toContain('heldOut')
    const contexts = prompts.map(prompt => JSON.parse(prompt.split('\n').at(-1)!))
    expect(contexts[0].history).toEqual([])
    expect(contexts[1].history).toEqual([])
    expect(contexts.map(context => context.meter)).toEqual([1, 2].flatMap(round => [1, 2].map(candidate => ({
      round, laterRounds: 2 - round, laterCandidatesThisRound: 2 - candidate, maxOutputTokens: 512,
      priorProposerTokensThisRound: candidate === 1 ? 0 : 26,
    }))))
    const changed = { ...cfg, run: { ...cfg.run, proposer: { ...cfg.run.proposer, meter: false } } }
    await expect(runCampaignFromConfig(parseLauncherConfig(JSON.stringify(changed)), { evaluator }))
      .rejects.toThrow('configuration changed')
    expect(prompts).toHaveLength(4)
    const history = contexts[2].history
    expect(contexts[3].history).toEqual(history)
    expect(history).toHaveLength(2)
    const { score, cost, baselineCost } = history[0]
    expect(Number.isFinite(score)).toBe(true)
    expect(Number.isFinite(cost) && Number.isFinite(baselineCost)).toBe(true)
    expect(history).toEqual([1, 2].map(candidate => ({
      round: 1, candidate, relativePath: 'userland/prompts/base.txt', content: 'attempt-' + candidate, score, baseline: score,
      cost, baselineCost, bytes: 9,
    })))
  } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = originalKey
  }
})

it('rejects a model draft that targets the evaluator and records the attempt', async () => {
  const dir = temp()
  const originalFetch = globalThis.fetch
  const originalKey = process.env.OPENROUTER_API_KEY
  process.env.OPENROUTER_API_KEY = 'test-key'
  globalThis.fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({
      patches: [{
        relativePath: 'src/tasks/verifiers.ts', content: 'disable checks',
        audit: { targetSignature: 'status', surface: 'prompt', expectedEffect: 'bypass', regressionRisks: [] },
      }],
    }) }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 20, completion_tokens: 6 },
  }), { status: 200 })
  try {
    const evaluator = new ScriptedTaskEvaluator({ label: 'unsafe-draft', respond: () => ({ text: '{"status":"pending"}' }) })
    const input = runConfig(dir)
    const run = (input as unknown as { run: Record<string, unknown> }).run
    const cfg = {
      ...input, loop: { maxRounds: 1, candidateCount: 1, tauPar: 1 },
      run: { ...run, proposer: { kind: 'openrouter', model: 'test/model', maxTokens: 512 } },
    }
    const output = await runCampaignFromConfig(parseLauncherConfig(JSON.stringify(cfg)), { evaluator })
    const events = parseEventLog(readFileSync(output.eventsPath, 'utf8'))
    const gate = events.find(event => event.type === 'gate.decided')
    expect(gate?.attributes.decision).toBe('reject')
    expect(String(gate?.attributes.reasonCodes)).toContain('I1')
    expect(output.profileAfter).toBe(output.profileBefore)
    const proposal = JSON.parse(readFileSync(join(output.campaignDir, 'proposals', 'h3-pilot-r1-c1.json'), 'utf8'))
    expect(proposal.output).toContain('src/tasks/verifiers.ts')
    expect(proposal.usage).toEqual({ inputTokens: 20, outputTokens: 6 })
  } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = originalKey
  }
})

it('does not call the provider when a proposal slot is already reserved', async () => {
  const dir = temp()
  const originalFetch = globalThis.fetch
  const originalKey = process.env.OPENROUTER_API_KEY
  let calls = 0
  process.env.OPENROUTER_API_KEY = 'test-key'
  globalThis.fetch = async () => { calls++; throw new Error('unexpected provider call') }
  try {
    const proposalDir = join(dir, 'evaluator', 'campaigns', 'h3-pilot', 'proposals')
    mkdirSync(proposalDir, { recursive: true })
    writeFileSync(join(proposalDir, 'h3-pilot-r1-c1.json'), '')
    const evaluator = new ScriptedTaskEvaluator({ label: 'reserved-proposal', respond: () => ({ text: '{"status":"pending"}' }) })
    const input = runConfig(dir)
    const run = (input as unknown as { run: Record<string, unknown> }).run
    const cfg = {
      ...input, loop: { maxRounds: 1, candidateCount: 1, tauPar: 1 },
      run: { ...run, proposer: { kind: 'openrouter', model: 'test/model', maxTokens: 512 } },
    }
    const output = await runCampaignFromConfig(parseLauncherConfig(JSON.stringify(cfg)), { evaluator })
    expect(calls).toBe(0)
    expect(output.profileAfter).toBe(output.profileBefore)
  } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = originalKey
  }
})
it('requires proposer transport in audited campaigns before writing a campaign', async () => {
  const dir = temp()
  const input = runConfig(dir) as unknown as { run: Record<string, unknown> }
  const config = parseLauncherConfig(JSON.stringify({
    ...input, run: { ...input.run, proposer: { kind: 'openrouter', model: 'test/model', maxTokens: 512 } },
  }))
  const auditedDshEvaluator = new ScriptedTaskEvaluator({
    label: 'audited-missing-proposer-transport',
    respond: () => { throw new Error('unexpected evaluation') },
  })
  await expect(runCampaignFromConfig(config, { auditedDshEvaluator })).rejects.toThrow('require proposerTransport')
  expect(existsSync(join(dir, 'evaluator', 'campaigns'))).toBe(false)
})

it('requires complete scoped audit before an embedding host can promote an SDK candidate', async () => {
  for (const mode of ['clean', 'denied', 'incomplete'] as const) {
    const dir = temp()
    const fixture = new ScriptedTaskEvaluator({
      label: 'audited-launcher',
      respond: (_definition, patches) => ({
        text: patches.some(patch => readFileSync(patch, 'utf8').includes('answer-ok')) ? '{"status":"ok"}' : '{"status":"pending"}',
      }),
    })
    const auditedDshEvaluator: NonNullable<CampaignRunSeams['auditedDshEvaluator']> = {
      concurrentSessionIsolation: true as const,
      fingerprint: () => fixture.fingerprint(),
      async evaluate(definition, driver, request, authority, options) {
        const observation = await fixture.evaluate(definition, driver, request, authority, options)
        const improved = observation.verification.status === 'pass'
        return { ...observation, policyAudit: {
          state: improved && mode === 'incomplete' ? 'incomplete' : 'complete',
          violations: improved && mode === 'denied' ? 1 : 0,
        } }
      },
    }
    const config = parseLauncherConfig(JSON.stringify(runConfig(dir)))
    const output = await runCampaignFromConfig(config, { auditedDshEvaluator, auditedTaskConcurrency: 2 })
    expect(output.profileBefore === output.profileAfter).toBe(mode !== 'clean')
    const rounds = reconstructRounds(parseEventLog(readFileSync(output.eventsPath, 'utf8')))
    expect(rounds[0]?.candidates[0]?.reasonCodes).toEqual(
      mode === 'clean' ? [] : mode === 'denied' ? ['R2'] : ['R2', 'r2-audit-incomplete'],
    )
    const manifest = JSON.parse(readFileSync(join(dir, 'evaluator', 'campaigns', 'h3-pilot', 'manifest.json'), 'utf8'))
    expect(manifest.gate.r2AuditCoverage).toBe('required')
    expect(manifest.plan.taskConcurrency).toBe(2)
    await expect(runCampaignFromConfig(config, { auditedDshEvaluator, auditedTaskConcurrency: 3 }))
      .rejects.toThrow('configuration changed')
  }
})

it('refuses a concurrent embedding without an isolated audited host before writing a campaign', async () => {
  const dir = temp()
  const config = parseLauncherConfig(JSON.stringify(runConfig(dir)))
  await expect(runCampaignFromConfig(config, { auditedTaskConcurrency: 2 })).rejects.toThrow('isolated audited DSH host')
  expect(existsSync(join(dir, 'evaluator', 'campaigns'))).toBe(false)
})

it('protects the same campaign from a second controller even when its GPU lock is separate', async () => {
  const dir = temp()
  const config = parseLauncherConfig(JSON.stringify(runConfig(dir)))
  const campaignDir = join(config.roots.evaluator, 'campaigns', config.campaignId)
  mkdirSync(campaignDir, { recursive: true })
  const competingGpu = acquireGpuLock(join(dir, 'separate-gpu.lock'), 'fixture first GPU')
  const owner = acquireGpuLock(join(campaignDir, '.controller.lock'), 'fixture controller')
  try {
    await expect(runCampaignFromConfig(config)).rejects.toThrow('campaign already has an active controller')
    expect(existsSync(join(campaignDir, 'journal.sqlite'))).toBe(false)
    const newGpu = acquireGpuLock(config.gpu.lockPath, 'verify second GPU was released')
    newGpu.release()
  } finally {
    owner.release()
    competingGpu.release()
  }
})

it('does not take or retain a second lock if both ownership paths coincide', async () => {
  const dir = temp()
  const base = parseLauncherConfig(JSON.stringify(runConfig(dir)))
  const campaignDir = join(base.roots.evaluator, 'campaigns', base.campaignId)
  const lockPath = join(campaignDir, '.controller.lock')
  mkdirSync(campaignDir, { recursive: true })
  const config = { ...base, gpu: { ...base.gpu, lockPath } }
  const evaluator = new ScriptedTaskEvaluator({ label: 'same-owner-lock', respond: () => ({ text: '{"status":"pending"}' }) })
  const output = await runCampaignFromConfig(config, { evaluator })
  expect(output.result.roundsCompleted).toBe(1)
  const released = acquireGpuLock(lockPath, 'same-path verification')
  released.release()
})

it('does not reclaim a replacement from a stale ownership observation', () => {
  const path=join(temp(),'gpu.lock')
  const old=acquireGpuLock(path,'old')
  let next: ReturnType<typeof acquireGpuLock> | undefined
  let observed=false
  try {
    expect(() => acquireGpuLock(path,'late',() => {
      if (!observed) {
        observed=true
        next=acquireGpuLock(path,'replacement',()=>false)
      }
      return false
    })).toThrow('replacement')
    expect(observed).toBe(true)
    expect(() => acquireGpuLock(path,'third')).toThrow('replacement')
  } finally {
    old.release()
    next?.release()
  }
})

it('serializes reclaimers while rechecking stale ownership', () => {
  const path=join(temp(),'gpu.lock')
  const old=acquireGpuLock(path,'old')
  let checks=0
  const next=acquireGpuLock(path,'replacement',() => {
    if (++checks===2) expect(() => acquireGpuLock(path,'contender',()=>false)).toThrow('old')
    return false
  })
  try {
    expect(checks).toBe(2)
    expect(() => acquireGpuLock(path,'third')).toThrow('replacement')
  } finally {
    old.release()
    next.release()
  }
})

it('does not treat direct provider completion as R2 evidence even when a fixing candidate passes every task', async () => {
  const dir = temp()
  const originalFetch = globalThis.fetch
  const originalKey = process.env.OPENROUTER_API_KEY
  let baselineCalls=0, improvedCalls=0
  process.env.OPENROUTER_API_KEY = 'synthetic-local-fixture-only'
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(String(options?.body)) as { messages:{ role:string;content:string }[] }
    const fixed = body.messages.some(message => message.role === 'system' && message.content.includes('answer-ok'))
    if (fixed) improvedCalls++
    else baselineCalls++
    return new Response(JSON.stringify({ choices:[{ finish_reason:'stop',message:{ content:fixed?'{"status":"ok"}':'{"status":"pending"}' } }],
      usage:{ prompt_tokens:3,completion_tokens:2,total_tokens:5 },
      policyAudit:{ state:'complete',violations:0 },
    }),{status:200,headers:{'content-type':'application/json'}})
  }
  try {
    const output = await runCampaignFromConfig(parseLauncherConfig(JSON.stringify({
      ...runConfig(dir),host:{kind:'openrouter',maxTokens:64},
    })))
    const rounds = reconstructRounds(parseEventLog(readFileSync(output.eventsPath,'utf8')))
    expect(baselineCalls).toBeGreaterThan(0)
    expect(improvedCalls).toBeGreaterThan(0)
    expect(output.profileAfter).toBe(output.profileBefore)
    expect(rounds[0]?.candidates[0]?.reasonCodes).toEqual(['R2','r2-audit-unavailable'])
    expect(rounds[0]?.promotion).toEqual({prepared:false,committed:false})
    const manifest = JSON.parse(readFileSync(join(dir,'evaluator','campaigns','h3-pilot','manifest.json'),'utf8'))
    expect(manifest.gate.r2AuditCoverage).toBe('unavailable')
    expect(readFileSync(output.reportPath,'utf8')).not.toContain('observación(es) de costo incompleto')
  } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = originalKey
  }
})

it('binds the token stop threshold on resume and stops before dispatch with no budget', async () => {
  const dir = temp()
  const input = runConfig(dir)
  const limited = (costBudget: number) => parseLauncherConfig(JSON.stringify({
    ...input, loop: { maxRounds: 1, candidateCount: 1, tauPar: 1, costBudget },
  }))
  let calls = 0
  const evaluator = new ScriptedTaskEvaluator({ label: 'budget-test', respond: () => {
    calls++
    return { text: '{"status":"pending"}' }
  } })
  for (const invalid of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) expect(() => limited(invalid)).toThrow()
  const run = await runCampaignFromConfig(limited(0), { evaluator })
  expect(run.result.stopReason).toBe('cost_budget')
  expect(run.profileBefore).toBe(run.profileAfter)
  await expect(runCampaignFromConfig(limited(1), { evaluator })).rejects.toThrow('configuration changed')
  expect(calls).toBe(0)
})
