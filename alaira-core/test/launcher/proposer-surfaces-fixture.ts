/** Shared world for proposer-surfaces.test.ts and its crash child (MOCK: scripted evaluator, stubbed proposer fetch). */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseLauncherConfig } from '../../src/launcher/config.ts'
import { runCampaignFromConfig, type CampaignRunSeams } from '../../src/launcher/compose.ts'
import { ScriptedTaskEvaluator } from '../contracts/doubles.ts'

const fixtures = fileURLToPath(new URL('../fixtures/launcher/', import.meta.url))
export const IDENTITY = { driverId: 'scripted-driver', modelId: 'scripted-model' } as const
export const NOISY = 'userland/skills/noisy-notes/SKILL.md'
export const CREATED = 'userland/skills/answer-format/SKILL.md'
export const COMPONENTS = 'userland/harness/components.json'
export const skill = (name: string, body: string) => `---\nname: ${name}\ndescription: Skill ${name}\n---\n${body}\n`

export interface WorldOptions {
  readonly loop: { maxRounds: number, candidateCount: number, tauPar: number }
  readonly proposer: Record<string, unknown>
  readonly baseFiles: Readonly<Record<string, string>>
  readonly surfaces?: readonly string[]
  readonly candidates?: readonly (readonly Record<string, unknown>[])[]
  /** `run.taskTokenBudget`; the scripted evaluator claims to enforce it, as compose requires. */
  readonly taskTokenBudget?: number
  /** End the process from the baseline evaluation of this round: a hard crash that journals nothing more. */
  readonly exitInBaselineOfRound?: number
  /** The config's gate block; `{ rho: 0.1 }` when omitted. */
  readonly gate?: Readonly<Record<string, unknown>>
}

/** Write the campaign inputs under `dir` (idempotent) and return a runner over them. */
export function world(dir: string, options: WorldOptions) {
  const base = join(dir, 'base')
  cpSync(join(fixtures, 'base'), base, { recursive: true })
  for (const [path, content] of Object.entries(options.baseFiles)) {
    mkdirSync(join(base, ...path.split('/').slice(0, -1)), { recursive: true })
    writeFileSync(join(base, ...path.split('/')), content)
  }
  const profile = JSON.parse(readFileSync(join(fixtures, 'harness-profile.json'), 'utf8')) as Record<string, unknown>
  writeFileSync(join(dir, 'harness-profile.json'), JSON.stringify({
    ...profile, skillSurface: true, ...(options.surfaces === undefined ? {} : { surfaces: options.surfaces }),
  }))
  writeFileSync(join(dir, 'candidates.json'), JSON.stringify({ rounds: options.candidates ?? [] }))
  const patchTexts: string[] = []
  let round = 0, stage = ''
  const sink = {
    publish(event: { type: string, roundNumber?: number, attributes: Readonly<Record<string, unknown>> }) {
      if (event.type === 'round.started') round = event.roundNumber ?? 0
      if (event.type === 'evaluation.started') stage = String(event.attributes.stage ?? '')
    },
    async flush() {},
  }
  const fixture = new ScriptedTaskEvaluator({
    label: 'proposer-surfaces',
    respond: (_definition, patches) => {
      if (round === options.exitInBaselineOfRound && stage === 'baseline') process.exit(70)
      const texts = patches.map(patch => readFileSync(patch, 'utf8'))
      patchTexts.push(...texts)
      // The noisy skill is what makes tasks fail; a skill that says answer-ok overrides it.
      const pass = texts.some(text => text.includes('answer-ok')) || !texts.some(text => text.includes('noise-marker'))
      return { text: pass ? '{"status":"ok"}' : '{"status":"pending"}' }
    },
  })
  const auditedDshEvaluator: NonNullable<CampaignRunSeams['auditedDshEvaluator']> & { readonly taskTokenBudget?: number } = {
    ...(options.taskTokenBudget === undefined ? {} : { taskTokenBudget: options.taskTokenBudget }),
    fingerprint: () => fixture.fingerprint(),
    async evaluate(definition, driver, request, authority, opts) {
      return { ...await fixture.evaluate(definition, driver, request, authority, opts), policyAudit: { state: 'complete', violations: 0 } }
    },
  }
  const roots = { evaluator: join(dir, 'evaluator'), proposer: join(dir, 'proposer') }
  const config = (proposer: Record<string, unknown>) => parseLauncherConfig(JSON.stringify({
    version: 1, campaignId: 'surfaces-pilot', enabled: true, roots,
    host: { kind: 'dsh-sdk', command: join(fixtures, 'scripted-runtime.mjs') },
    model: { provider: 'local', model: 'qwen2.5-coder-7b' },
    gpu: { vendor: 'nvidia', allowFallback: false, lockPath: join(dir, 'gpu.lock') },
    loop: options.loop, gate: options.gate ?? { rho: 0.1 }, events: { jsonl: true },
    run: {
      goal: 'make status tasks pass', catalogDirectory: join(fixtures, 'catalog'), partitionSeed: 'launcher-seed', repetitions: 1,
      ...(options.taskTokenBudget === undefined ? {} : { taskTokenBudget: options.taskTokenBudget }),
      harnessProfile: join(dir, 'harness-profile.json'), baseProfileDirectory: base,
      identity: IDENTITY, markActor: 'alaira-launcher',
      proposer: proposer.kind === 'scripted' ? { ...proposer, patchesFile: join(dir, 'candidates.json') } : proposer,
    },
  }))
  const seams = {
    auditedDshEvaluator, sinks: [sink],
    // The stubbed fetch answers every request; this endpoint is never contacted.
    ...(options.proposer.kind === 'openrouter' ? { proposerTransport: { endpoint: 'http://127.0.0.1:9/v1', apiKey: 'test-key' } } : {}),
  }
  return {
    roots, patchTexts,
    run: (proposer: Record<string, unknown> = options.proposer) => runCampaignFromConfig(config(proposer), seams),
  }
}

/** A draft that edits the base prompt and names the first editable failure group, as v2 requires. */
export function promptDraft(prompt: string) {
  const context = JSON.parse(prompt.split('\n').at(-1)!) as { evidence: { groups: { signatureKey: string, editable?: false }[] } }
  const targetSignature = context.evidence.groups.find(group => group.editable !== false)?.signatureKey ?? 'simplify'
  return { patches: [{
    relativePath: 'userland/prompts/base.txt', content: 'still pending',
    audit: { targetSignature, surface: 'prompt', expectedEffect: 'status tasks pass', regressionRisks: [] },
  }] }
}

/** Replace fetch with a proposer that answers `reply(prompt)`; returns the prompts seen and a restore function. */
export function stubProposer(reply: (prompt: string) => unknown): { prompts: string[], restore: () => void } {
  const prompts: string[] = []
  const original = globalThis.fetch
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] }
    prompts.push(body.messages[0]!.content)
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(reply(body.messages[0]!.content)) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 20, completion_tokens: 6 },
    }), { status: 200 })
  }
  return { prompts, restore: () => { globalThis.fetch = original } }
}
