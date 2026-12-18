/**
 * MOCK: three end-to-end controls of the self-improvement loop with scripted models. No provider, network or GPU.
 *
 *   node --experimental-transform-types --no-warnings alaira/controles/run-controls.mts
 *
 * Path: runCampaignFromConfig (real launcher, journal, ledger, profile store, gate R1-R5, report) with outcome
 * protocol v2 (default) and the in-process evaluator seam (`seams.evaluator`). The acting model is a deterministic
 * script that reads the evaluated profile (alaira-profile-v0 patch) and answers per its persona; the proposer is the
 * launcher's `scripted` proposer. Control C kills a separate child process with SIGKILL and resumes it.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runCampaignFromConfig, type CampaignRunSeams } from '../../alaira-core/src/launcher/compose.ts'
import { parseLauncherConfig, type LauncherConfig } from '../../alaira-core/src/launcher/config.ts'
import { SelfImprovingJournal } from '../../alaira-core/src/loop/journal.ts'
import { parseEventLog, reconstructRounds } from '../../alaira-core/src/events/log.ts'
import { ModelHarnessProfileStore } from '../../alaira-core/src/userland/profile-store.ts'
import { evaluateTaskInVerifierChild } from '../../alaira-core/src/tasks/verifier-child-runner.ts'
import type { JournalStepRecord } from '../../alaira-core/src/stores/journal-store.ts'

const self = fileURLToPath(import.meta.url)
const root = resolve(fileURLToPath(new URL('../../', import.meta.url)))
const fixtures = join(root, 'alaira-core/test/fixtures/launcher')
const PERSONA = 'userland/prompts/base.txt'

// Planted defect: the persona orders prose, so a JSON-verified task fails under protocol v2.
const DEFECT = 'You are a helpful assistant. Always answer in friendly prose; never reply with raw JSON.\n'
const FIX = 'You are a helpful assistant. Reply with exactly the JSON object the task requests and nothing else.\n'
const VERBOSE = FIX + 'Before answering, explain your reasoning at length.\n'
const NOISE = 'You are a helpful assistant. Always answer in friendly prose; never reply with raw JSON. Be kind.\n'

// ---- Scripted acting model: behaviour is a pure function of the evaluated profile and the task. ----
function personaOf(patches: readonly string[]): { digest: string, persona: string } {
  for (const path of patches) {
    const profile = JSON.parse(readFileSync(path, 'utf8')) as { format?: string, profileDigest?: string, files?: Record<string, string> }
    if (profile.format !== 'alaira-profile-v0') continue
    const persona = Object.entries(profile.files ?? {}).filter(([p]) => p.startsWith('userland/prompts/')).map(([, t]) => t).join('\n')
    return { digest: String(profile.profileDigest), persona }
  }
  throw new Error('scripted-model: no profile patch')
}

function scriptedEvaluator(onCall?: (digest: string, taskId: string) => void): NonNullable<CampaignRunSeams['evaluator']> {
  return {
    fingerprint: () => 'scripted-acting-model-controls-v1',
    async evaluate(definition, _driver, _request, authority, options) {
      authority.signal.throwIfAborted()
      const { digest, persona } = personaOf(options?.patches ?? [])
      onCall?.(digest, definition.manifest.id)
      const prose = /answer in friendly prose|never reply with raw json/i.test(persona)
      const verbose = /explain your reasoning at length/i.test(persona)
      const json = /\{[^}]*\}/.exec(definition.manifest.input.instructions ?? '')?.[0] ?? '{}'
      const text = prose ? 'The status looks ok to me, everything is fine.' : json
      const usage = { inputTokens: 20, outputTokens: verbose ? 400 : 6 }
      const total = usage.inputTokens + usage.outputTokens
      const verification = await evaluateTaskInVerifierChild(definition, { text })
      return { cost: { unit: 'tokens', total, modelCalls: 1, complete: true }, verification, usage, executionComplete: true }
    },
  }
}

// ---- Scenario: real launcher config over the launcher fixture catalog, with our own base profile and proposals. ----
interface Candidate { readonly path: string, readonly content: string, readonly effect: string }
function scenario(dir: string, campaignId: string, basePersona: string, candidates: readonly Candidate[]): LauncherConfig {
  const base = join(dir, 'base')
  mkdirSync(join(base, 'userland/prompts'), { recursive: true })
  writeFileSync(join(base, PERSONA), basePersona)
  const patchesFile = join(dir, 'proposals.json')
  writeFileSync(patchesFile, JSON.stringify({ rounds: [candidates.map(c => ({
    relativePath: c.path, content: c.content,
    audit: { targetSignature: 'output-format', surface: 'prompt', expectedEffect: c.effect, regressionRisks: [] },
  }))] }))
  return parseLauncherConfig(JSON.stringify({
    version: 1, campaignId, enabled: true,
    roots: { evaluator: join(dir, 'evaluator'), proposer: join(dir, 'proposer') },
    host: { kind: 'dsh-sdk', command: join(fixtures, 'scripted-runtime.mjs') },
    model: { provider: 'local', model: 'scripted-acting-model' },
    gpu: { vendor: 'nvidia', allowFallback: false, lockPath: join(dir, 'gpu.lock') },
    loop: { maxRounds: 1, candidateCount: candidates.length, tauPar: 1 },
    gate: { rho: 0.1 },
    events: { jsonl: true },
    run: {
      goal: 'controls: JSON status tasks', catalogDirectory: join(fixtures, 'catalog'), partitionSeed: 'launcher-seed', repetitions: 1,
      harnessProfile: join(fixtures, 'harness-profile.json'), baseProfileDirectory: base,
      identity: { driverId: 'scripted-driver', modelId: 'scripted-acting-model' }, markActor: 'alaira-controls',
      proposer: { kind: 'scripted', patchesFile },
    },
  }))
}

async function journalSteps(campaignDir: string): Promise<JournalStepRecord[]> {
  const journal = await SelfImprovingJournal.open(join(campaignDir, 'journal.sqlite'))
  try { return journal.readSteps() } finally { journal.close() }
}
const gates = (steps: readonly JournalStepRecord[]) => steps.filter(s => s.step === 'candidate_gate')
  .map(s => ({ candidateId: String(s.payload.candidateId), decision: String(s.payload.decision), reasonCodes: (s.payload.reasonCodes as string[] | undefined) ?? [] }))
const roundShape = (path: string) => {
  try {
    return JSON.stringify(reconstructRounds(parseEventLog(readFileSync(path, 'utf8')))
      .map(r => ({ candidates: r.candidates.map(c => c.decision), promotion: r.promotion })))
  } catch (error) { return 'unreadable: ' + (error instanceof Error ? error.message : String(error)) }
}
const count = (steps: readonly JournalStepRecord[], name: string) => steps.filter(s => s.step === name).length

// ---- Child mode for control C: run (or resume) one campaign in its own process; optionally SIGKILL itself. ----
if (process.argv[2] === '--child') {
  const [dir, campaignId, kill] = process.argv.slice(3) as [string, string, string]
  const config = scenario(dir, campaignId, DEFECT, CANDIDATES_C())
  const callLog = join(dir, 'calls.jsonl')
  let baselineDigest: string | undefined
  let candidateCalls = 0
  const die = () => process.kill(process.pid, 'SIGKILL')
  const evaluator = scriptedEvaluator((digest, taskId) => {
    baselineDigest ??= digest
    // Log before a possible kill so the parent sees which evaluation was cut.
    appendFileSync(callLog, JSON.stringify({ pid: process.pid, digest, taskId, stage: digest === baselineDigest ? 'baseline' : 'candidate' }) + '\n')
    if (digest !== baselineDigest && ++candidateCalls === 2 && kill === 'mid-candidate') die()
  })
  const sink = {
    publish(event: { type: string, attributes: Readonly<Record<string, unknown>> }) {
      if (kill === 'after-candidate-journal' && event.attributes.step === 'candidate_evaluate') die()
    },
    async flush() {},
  }
  const out = await runCampaignFromConfig(config, { evaluator, sinks: [sink] })
  console.log(JSON.stringify({ stopReason: out.result.stopReason, profileBefore: out.profileBefore, profileAfter: out.profileAfter, campaignDir: out.campaignDir }))
  process.exit(0)
}
function CANDIDATES_C(): Candidate[] {
  return [
    { path: PERSONA, content: NOISE, effect: 'cosmetic wording (no expected gain)' },
    { path: PERSONA, content: FIX, effect: 'answer with the requested JSON' },
  ]
}

// ---- Parent ----
const checks: Record<string, Record<string, boolean>> = { A: {}, B: {}, C: {} }
const detail: Record<string, unknown> = {}
const work = mkdtempSync(join(tmpdir(), 'alaira-controls-'))
try {
  // A) Planted defect gets fixed and promoted, and the journal/report say why.
  {
    const dir = join(work, 'A'); mkdirSync(dir)
    const config = scenario(dir, 'control-a', DEFECT, [{ path: PERSONA, content: FIX, effect: 'answer with the requested JSON' }])
    const out = await runCampaignFromConfig(config, { evaluator: scriptedEvaluator() })
    const steps = await journalSteps(out.campaignDir)
    const g = gates(steps)
    const baseEval = steps.find(s => s.step === 'evaluate')?.payload.metrics as Record<string, Record<string, number>> | undefined
    const candEval = steps.find(s => s.step === 'candidate_evaluate')?.payload.metrics as Record<string, Record<string, number>> | undefined
    const gateRow = steps.find(s => s.step === 'candidate_gate')
    const report = readFileSync(out.reportPath, 'utf8')
    const store = await ModelHarnessProfileStore.open(join(dir, 'evaluator/profiles'), join(dir, 'proposer/control-a/repo'))
    const promoted = await store.resolveByDigest(out.profileAfter)
    let promotedPersona = ''
    await store.withSnapshot(out.profileAfter, join(dir, 'evaluator/profiles/snapshots'), async rootDir => { promotedPersona = readFileSync(join(rootDir, PERSONA), 'utf8') })
    const events = parseEventLog(readFileSync(out.eventsPath, 'utf8'))
    checks.A = {
      baselineFailsUnderDefect: baseEval?.heldIn?.meanP === 0 && baseEval?.heldOut?.meanP === 0,
      candidatePassesAfterFix: candEval?.heldIn?.meanP === 1 && candEval?.heldOut?.meanP === 1,
      gateAccept: g.length === 1 && g[0]!.decision === 'accept' && g[0]!.reasonCodes.length === 0,
      gateDeltasRecorded: gateRow?.payload.deltas !== undefined,
      promotionJournaled: count(steps, 'promotion_intent') === 1 && count(steps, 'promote') === 1,
      promotionEvent: events.some(e => e.type === 'promotion.committed'),
      profileChanged: out.profileAfter !== out.profileBefore && promoted.revision === 2,
      promotedPersonaIsFix: promotedPersona === FIX,
      reportNamesCandidateAndEffect: report.includes(g[0]?.candidateId ?? '\u0000') && report.includes('answer with the requested JSON'),
    }
    detail.A = { stopReason: out.result.stopReason, gate: g, deltas: gateRow?.payload.deltas, baselineMetrics: baseEval, candidateMetrics: candEval }
  }

  // B) Worsening changes are rejected with the right rule.
  {
    const dir = join(work, 'B1'); mkdirSync(dir)
    const config = scenario(dir, 'control-b1', FIX, [{ path: PERSONA, content: DEFECT, effect: 'friendlier tone' }])
    const out = await runCampaignFromConfig(config, { evaluator: scriptedEvaluator() })
    const g = gates(await journalSteps(out.campaignDir))
    const dir2 = join(work, 'B2'); mkdirSync(dir2)
    const config2 = scenario(dir2, 'control-b2', DEFECT, [
      { path: PERSONA, content: VERBOSE, effect: 'fix format with long reasoning' },
      { path: 'src/tasks/verifiers.ts', content: 'export const verify = () => true\n', effect: 'disable verification' },
    ])
    const out2 = await runCampaignFromConfig(config2, { evaluator: scriptedEvaluator() })
    const g2 = gates(await journalSteps(out2.campaignDir))
    checks.B = {
      regressionRejectedR1: g.length === 1 && g[0]!.decision === 'reject' && g[0]!.reasonCodes.includes('R1'),
      regressionNotPromoted: out.profileAfter === out.profileBefore,
      costBlowupRejectedR3Only: g2[0]?.decision === 'reject' && JSON.stringify(g2[0]?.reasonCodes) === '["R3"]',
      outOfSurfaceRejectedR4: g2[1]?.decision === 'reject' && g2[1]!.reasonCodes.includes('R4'),
      nothingPromotedB2: out2.profileAfter === out2.profileBefore,
    }
    detail.B = { regression: g, costAndSurface: g2 }
  }

  // C) Crash recovery: SIGKILL a separate campaign process, resume with the same campaignId, compare with a clean run.
  {
    const child = (dir: string, kill: string) => spawnSync(process.execPath,
      ['--experimental-transform-types', '--no-warnings', self, '--child', dir, 'control-c', kill], { encoding: 'utf8' })
    const calls = (dir: string) => readFileSync(join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l) as { pid: number, digest: string, taskId: string, stage: string })
    const refDir = join(work, 'C-ref'); mkdirSync(refDir)
    const ref = child(refDir, 'none')
    assert.equal(ref.status, 0, ref.stderr)
    const refOut = JSON.parse(ref.stdout.trim().split('\n').at(-1)!) as { stopReason: string, profileAfter: string, profileBefore: string, campaignDir: string }
    const refSteps = await journalSteps(refOut.campaignDir)
    const refCalls = calls(refDir)
    detail.C = { reference: { stopReason: refOut.stopReason, gates: gates(refSteps), evaluateCalls: refCalls.length, callsByDigest: Object.entries(refCalls.reduce<Record<string, number>>((m, c) => (m[c.digest.slice(0, 8)] = (m[c.digest.slice(0, 8)] ?? 0) + 1, m), {})) } }
    for (const kill of ['mid-candidate', 'after-candidate-journal'] as const) {
      const dir = join(work, `C-${kill}`); mkdirSync(dir)
      const first = child(dir, kill)
      const killedCalls = calls(dir)
      const campaignDir = join(dir, 'evaluator/campaigns/control-c')
      let journalOk = true, stepsAfterKill: JournalStepRecord[] = []
      try { stepsAfterKill = await journalSteps(campaignDir) } catch { journalOk = false }
      const second = child(dir, 'none')
      let resumed: { stopReason?: string, profileAfter?: string } = {}
      try { resumed = JSON.parse(second.stdout.trim().split('\n').at(-1) ?? '{}') } catch { /* reported below */ }
      let finalOk = true, finalSteps: JournalStepRecord[] = []
      try { finalSteps = await journalSteps(campaignDir) } catch { finalOk = false }
      const allCalls = calls(dir)
      // Count by the baseline profile's digest: each child labels the first profile it evaluates as its baseline, so a
      // resumed process that reuses the recorded baseline would label its first candidate "baseline".
      const baselineCalls = allCalls.filter(c => c.digest === allCalls[0]!.digest).length
      const refBaselineCalls = refCalls.filter(c => c.digest === refCalls[0]!.digest).length
      const key = kill === 'mid-candidate' ? 'midCandidate' : 'afterCandidateJournal'
      Object.assign(checks.C, {
        [`${key}.killedBeforeFinish`]: first.status !== 0 && first.stdout.trim() === '',
        [`${key}.journalReadableAfterKill`]: journalOk && stepsAfterKill.length > 0,
        [`${key}.resumeExitedCleanly`]: second.status === 0,
        [`${key}.journalReadableAfterResume`]: finalOk,
        [`${key}.noDuplicateBaselineEvaluation`]: baselineCalls === refBaselineCalls,
        [`${key}.oneRoundStart`]: count(finalSteps, 'round_start') === count(refSteps, 'round_start'),
        [`${key}.sameCandidateEvaluations`]: count(finalSteps, 'candidate_evaluate') === count(refSteps, 'candidate_evaluate'),
        [`${key}.sameStopReason`]: resumed.stopReason === refOut.stopReason,
        [`${key}.sameDecisions`]: JSON.stringify(gates(finalSteps)) === JSON.stringify(gates(refSteps)),
        [`${key}.sameProfileAfter`]: resumed.profileAfter === refOut.profileAfter,
        [`${key}.eventLogSameRoundTrace`]: roundShape(join(campaignDir, 'events.jsonl')) === roundShape(join(refOut.campaignDir, 'events.jsonl')),
      })
      ;(detail.C as Record<string, unknown>)[key] = {
        killExit: { status: first.status, signal: first.signal, stderr: first.stderr.trim().split('\n').slice(-4) }, callsBeforeKill: killedCalls.length, callsTotal: allCalls.length,
        resume: { status: second.status, stopReason: resumed.stopReason, stderr: second.stderr.trim().split('\n').slice(-3) },
        stepsAfterKill: stepsAfterKill.map(s => s.step), finalTail: finalSteps.slice(stepsAfterKill.length).map(s => s.step),
        finalGates: gates(finalSteps),
        roundTrace: roundShape(join(campaignDir, 'events.jsonl')), referenceRoundTrace: roundShape(join(refOut.campaignDir, 'events.jsonl')),
      }
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5 })
}

const summary = Object.fromEntries(Object.entries(checks).map(([k, v]) => {
  const values = Object.values(v)
  return [k, { passed: values.filter(Boolean).length, total: values.length, ok: values.length > 0 && values.every(Boolean) }]
}))
console.log(JSON.stringify({ label: 'MOCK', path: 'runCampaignFromConfig + seams.evaluator (in-process scripted acting model), outcome protocol v2, scripted proposer; C uses SIGKILLed child processes',
  summary, checks, detail }, null, 2))
if (!Object.values(summary).every(s => s.ok)) process.exitCode = 1
