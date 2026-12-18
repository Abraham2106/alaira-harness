/** Skills surface end to end (MOCK evaluator): opt-in flag, DSH patch with skills, proposal-time rejection. */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from '../harness.ts'
import { parseLauncherConfig } from '../../src/launcher/config.ts'
import { runCampaignFromConfig, type CampaignRunSeams } from '../../src/launcher/compose.ts'
import { ScriptedTaskEvaluator } from '../contracts/doubles.ts'
import { parseEventLog } from '../../src/events/log.ts'

const fixtures = fileURLToPath(new URL('../fixtures/launcher/', import.meta.url))
const SKILL_PATH = 'userland/skills/status-format/SKILL.md'
const skill = (body: string) => `---\nname: status-format\ndescription: How to answer status tasks\n---\n${body}\n`
const audit = { targetSignature: 'status-format', surface: 'skill', expectedEffect: 'status tasks pass', regressionRisks: [] }

function setup(skillSurface: boolean, candidates: readonly { relativePath: string, content: string }[],
  baseFiles: Readonly<Record<string, string>> = {}, baseSkill = skillSurface) {
  const dir = mkdtempSync(join(tmpdir(), 'alaira-skills-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const base = join(dir, 'base')
  cpSync(join(fixtures, 'base'), base, { recursive: true })
  const files = { ...(baseSkill ? { [SKILL_PATH]: skill('Answer briefly.') } : {}), ...baseFiles }
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(base, ...path.split('/').slice(0, -1)), { recursive: true })
    writeFileSync(join(base, ...path.split('/')), content)
  }
  const profile = JSON.parse(readFileSync(join(fixtures, 'harness-profile.json'), 'utf8')) as Record<string, unknown>
  writeFileSync(join(dir, 'harness-profile.json'), JSON.stringify(skillSurface ? { ...profile, skillSurface: true } : profile))
  writeFileSync(join(dir, 'candidates.json'), JSON.stringify({ rounds: [candidates.map(candidate => ({ ...candidate, audit }))] }))
  const patchTexts: string[] = []
  const fixture = new ScriptedTaskEvaluator({
    label: 'skills-surface',
    respond: (_definition, patches) => {
      const texts = patches.map(patch => readFileSync(patch, 'utf8'))
      patchTexts.push(...texts)
      return { text: texts.some(text => text.includes('answer-ok')) ? '{"status":"ok"}' : '{"status":"pending"}' }
    },
  })
  const auditedDshEvaluator: NonNullable<CampaignRunSeams['auditedDshEvaluator']> = {
    fingerprint: () => fixture.fingerprint(),
    async evaluate(definition, driver, request, authority, options) {
      return { ...await fixture.evaluate(definition, driver, request, authority, options), policyAudit: { state: 'complete', violations: 0 } }
    },
  }
  const config = parseLauncherConfig(JSON.stringify({
    version: 1, campaignId: 'skills-pilot', enabled: true,
    roots: { evaluator: join(dir, 'evaluator'), proposer: join(dir, 'proposer') },
    host: { kind: 'dsh-sdk', command: join(fixtures, 'scripted-runtime.mjs') },
    model: { provider: 'local', model: 'qwen2.5-coder-7b' },
    gpu: { vendor: 'nvidia', allowFallback: false, lockPath: join(dir, 'gpu.lock') },
    loop: { maxRounds: 1, candidateCount: candidates.length, tauPar: 1 },
    gate: { rho: 0.1 }, events: { jsonl: true },
    run: {
      goal: 'make status tasks pass', catalogDirectory: join(fixtures, 'catalog'), partitionSeed: 'launcher-seed', repetitions: 1,
      harnessProfile: join(dir, 'harness-profile.json'), baseProfileDirectory: base,
      identity: { driverId: 'scripted-driver', modelId: 'scripted-model' }, markActor: 'alaira-launcher',
      proposer: { kind: 'scripted', patchesFile: join(dir, 'candidates.json') },
    },
  }))
  return { run: () => runCampaignFromConfig(config, { auditedDshEvaluator }), patchTexts }
}

// Admission denial reaches the gate as R4 (out of the editable surface) without an evaluation.
const gateDecisions = (eventsPath: string) => parseEventLog(readFileSync(eventsPath, 'utf8'))
  .filter(event => event.type === 'gate.decided').map(event => `${String(event.attributes.decision)}:${String(event.attributes.reasonCodes)}`)

it('evaluates an opted-in skill edit as a DSH runtime skill and rejects skill files DSH would drop before evaluation', async () => {
  const { run, patchTexts } = setup(true, [
    { relativePath: SKILL_PATH, content: skill('Always answer-ok: reply with exactly the JSON the task asks for.') },
    { relativePath: 'userland/skills/status-format/notes.md', content: 'answer-ok' },
    { relativePath: SKILL_PATH, content: 'answer-ok without frontmatter' },
  ])
  const output = await run()
  expect(output.profileAfter).not.toBe(output.profileBefore)
  expect(patchTexts.length > 0).toBe(true)
  expect(patchTexts.every(text => text.includes('- id: alaira-profile-skills') && text.includes('"name":"status-format"'))).toBe(true)
  expect(patchTexts.some(text => text.includes('Always answer-ok'))).toBe(true)
  expect(patchTexts.some(text => text.includes('without frontmatter') || text.includes('notes.md'))).toBe(false)
  expect(gateDecisions(output.eventsPath)).toEqual(['accept:', 'reject:R4', 'reject:R4'])
})

it('keeps prompt-only campaigns prompt-only: a skill proposal is refused at admission, not dropped by the evaluator', async () => {
  const { run, patchTexts } = setup(false, [
    { relativePath: 'userland/prompts/format.txt', content: 'Always answer-ok.\n' },
    { relativePath: SKILL_PATH, content: skill('answer-ok') },
  ])
  const output = await run()
  expect(output.profileAfter).not.toBe(output.profileBefore)
  expect(patchTexts.some(text => text.includes('alaira-profile-skills'))).toBe(false)
  expect(patchTexts.some(text => text.includes('Always answer-ok'))).toBe(true)
  expect(gateDecisions(output.eventsPath)).toEqual(['accept:', 'reject:R4'])
})

const named = (name: string, body: string) => ({
  relativePath: `userland/skills/${name}/SKILL.md`, content: `---\nname: ${name}\ndescription: Extra skill ${name}\n---\n${body}\n`,
})

// Each candidate below is valid on its own (per-file check and budget); only the whole resulting profile is refused.
it('refuses at proposal time a ninth skill that the evaluator would refuse, before it costs an evaluation', async () => {
  const extra = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(n => named(`extra-${n}`, 'Keep it short.')).map(f => [f.relativePath, f.content]))
  const { run, patchTexts } = setup(true, [
    named('ninth-skill', 'ninth-marker answer-ok'),
    { relativePath: SKILL_PATH, content: skill('Always answer-ok: reply with exactly the JSON the task asks for.') },
  ], extra)
  const output = await run()
  expect(gateDecisions(output.eventsPath)).toEqual(['reject:R4', 'accept:'])
  expect(patchTexts.some(text => text.includes('ninth-marker'))).toBe(false)
  expect(output.profileAfter).not.toBe(output.profileBefore)
})

it('refuses at proposal time a skill that takes the profile past 16 KiB of SKILL.md', async () => {
  const filler = 'x'.repeat(3500)
  const extra = Object.fromEntries(['a', 'b', 'c', 'd'].map(n => named(`big-${n}`, filler)).map(f => [f.relativePath, f.content]))
  const { run, patchTexts } = setup(true, [named('overflow', 'overflow-marker ' + 'y'.repeat(2500))], extra)
  const output = await run()
  expect(gateDecisions(output.eventsPath)).toEqual(['reject:R4'])
  expect(patchTexts.some(text => text.includes('overflow-marker'))).toBe(false)
  expect(output.profileAfter).toBe(output.profileBefore)
})

it('refuses at proposal time a skill when the profile narrows tools, which would remove the skill tool', async () => {
  const { run, patchTexts } = setup(true, [named('tools-clash', 'clash-marker answer-ok')],
    { 'userland/harness/components.json': JSON.stringify({ tools: ['read'] }) }, false)
  const output = await run()
  expect(gateDecisions(output.eventsPath)).toEqual(['reject:R4'])
  expect(patchTexts.length > 0).toBe(true)
  expect(patchTexts.some(text => text.includes('clash-marker'))).toBe(false)
  expect(output.profileAfter).toBe(output.profileBefore)
})
