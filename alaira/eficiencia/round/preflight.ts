/**
 * Preflight, loopback only (a scripted tool-using stand-in model, never the provider):
 *  1. capture both arms on the first task through the egress proxy in audit mode;
 *  2. check arm equivalence (model, output cap, tools, system prompt) and that the candidate differs only by dropping
 *     inherited workspace context; check no forbidden content and no other task anywhere;
 *  3. derive the authorized scope per task and arm from the capture;
 *  4. replay two tasks per arm through the proxy in enforce mode: zero blocks, with tool results exercised;
 *  5. negative self-test: the policy must reject injected out-of-scope content;
 *  6. write the outbound manifest: exactly what a real run would send, by arm, and its digest.
 * The real run needs the user's authorization of that digest (see the composition root).
 */
import { withoutOutputCap } from './measure-only.mjs'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { candidateSurfaceChecks } from './surface.mjs'
import { digest, parseOutboundRequest, type OutboundRequest } from '../egress/request.ts'
import { FixtureIndex } from '../egress/provenance.ts'
import { containsForbiddenLiteral, evaluatePolicy, type EgressScope, type ForbiddenContent } from '../egress/policy.ts'
import { EgressProxy } from '../egress/proxy.ts'
import { startScriptedToolModel } from '../testing/scripted-model.mjs'
import type { EvaluationEnvironment } from './environment.ts'
import { ARMS, type Arm, type FrozenPlan } from './plan.ts'

export interface TaskCatalogView {
  get(id: string): { readonly manifest: { readonly id: string, readonly input: { readonly instructions: string, readonly fixtures: Readonly<Record<string, string>> } } }
  ids(): readonly string[]
}

export interface PreflightResult {
  readonly checks: Readonly<Record<string, boolean>>
  readonly passed: boolean
  readonly manifestDigest: string
  scopeFor(task: string, arm: Arm): EgressScope
}

export async function runPreflight(input: {
  readonly root: string, readonly dir: string, readonly plan: FrozenPlan, readonly environment: EvaluationEnvironment,
  readonly catalog: TaskCatalogView, readonly forbidden: ForbiddenContent,
}): Promise<PreflightResult> {
  const { root, dir, plan, environment, catalog, forbidden } = input
  const [firstTask] = plan.tasks
  if (firstTask === undefined) throw new Error('preflight: the plan has no tasks')
  const task = (id: string) => catalog.get(id)
  const inScopeTexts = (id: string) => [id, task(id).manifest.input.instructions]

  // 1. Capture.
  const capture: Record<Arm, string[]> = { base: [], candidate: [] }
  {
    const model = await startScriptedToolModel()
    const proxy = await new EgressProxy({ upstream: model.url, key: 'loopback', log: join(dir, 'preflight-egress.jsonl'), mode: 'audit' }).start()
    const evaluator = environment.bind(proxy.url, 'preflight-capture')
    try {
      for (const arm of ARMS) {
        const scope = captureScope(firstTask, arm, task(firstTask).manifest.input.instructions, forbidden)
        const { report } = await proxy.within({ ...scope, ...(plan.maxOutput === null ? { projectRequest: withoutOutputCap } : {}) }, () => evaluator.evaluate(task(firstTask), arm))
        capture[arm] = [...report.captured]
      }
    } finally { proxy.close(); model.close() }
  }
  if (!capture.base.length || !capture.candidate.length) throw new Error('preflight: an arm sent no request')
  // Local diagnostics only (never sent anywhere): the captured loopback bodies.
  if (process.env.ALAIRA_EFF_DUMP === '1') writeFileSync(join(dir, 'preflight-capture.local.json'), JSON.stringify(capture))
  const instructions = task(firstTask).manifest.input.instructions
  const first = { base: parseOutboundRequest(capture.base[0]!, instructions), candidate: parseOutboundRequest(capture.candidate[0]!, instructions) }
  const all = [...capture.base, ...capture.candidate].map(raw => parseOutboundRequest(raw, instructions))

  // 2. Equivalence and content checks.
  const reminders = (r: OutboundRequest, kind: string) => r.user.filter(m => m.kind === kind).map(m => m.text)
  const skills = (r: OutboundRequest) => new Set(r.user.flatMap(m => m.skills ?? []))
  const [B, C] = [first.base, first.candidate]
  const otherTasks = catalog.ids().filter(id => id !== firstTask).flatMap(inScopeTexts)
  const checks: Record<string, boolean> = {
    sameModel: B.model === plan.model && C.model === plan.model,
    sameOutputCap: B.maxTokens === plan.maxOutput && C.maxTokens === plan.maxOutput,
    ...candidateSurfaceChecks(plan.change, B, C, (id: string) => existsSync(join(root, '.agents/skills', id))),
    // A systemPrompt change must shorten the system prompt; every other change must leave it identical.
    ...(plan.change.systemPrompt === 'minimal' ? { systemPromptShorter: C.systemBytes < B.systemBytes } : { sameSystemPrompt: B.systemDigest === C.systemDigest }),
    sameSessionContext: JSON.stringify(reminders(B, 'session-context')) === JSON.stringify(reminders(C, 'session-context')),
    noUnknownUserMessages: all.every(r => r.user.every(m => m.kind !== 'unknown')),
    noForbiddenContent: all.every(r => forbidden.strings.every(f => !containsForbiddenLiteral(r, f))
      && forbidden.patterns.every(p => !p.test(r.raw) && !r.decoded.some(t => p.test(t)))),
    noOtherTasks: all.every(r => otherTasks.every(text => !r.decoded.some(t => t.includes(text)))),
  }

  // 3. Authorized scope, per task and arm.
  const scopeFor = (id: string, arm: Arm): EgressScope => {
    const r = arm === 'base' ? B : C
    return { task: id, arm, instructions: task(id).manifest.input.instructions, model: plan.model, maxTokens: plan.maxOutput,
      toolsDigest: r.toolsDigest, systemDigest: r.systemDigest,
      reminders: { 'session-context': new Set(reminders(r, 'session-context')), 'inherited-instructions': new Set(reminders(r, 'inherited-instructions')) },
      skills: skills(r), skillCatalogs: new Set(reminders(r, 'skill-catalog')), fixtures: new FixtureIndex(task(id).manifest.input.fixtures), forbidden,
      ...(plan.maxOutput === null ? { projectRequest: withoutOutputCap } : {}) }
  }

  // 4. Enforcing replay on loopback.
  {
    const model = await startScriptedToolModel()
    const proxy = await new EgressProxy({ upstream: model.url, key: 'loopback', log: join(dir, 'preflight-egress.jsonl') }).start()
    const evaluator = environment.bind(proxy.url, 'preflight-replay')
    let blocked = 0, forwarded = 0
    try {
      for (const id of plan.tasks.slice(0, 2)) for (const arm of ARMS) {
        const { report } = await proxy.within(scopeFor(id, arm), () => evaluator.evaluate(task(id), arm))
        blocked += report.blocked; forwarded += report.forwarded
      }
    } finally { proxy.close(); model.close() }
    const toolResults = Math.max(0, ...model.requests.map((raw: string) => (JSON.parse(raw).messages ?? []).filter((m: { role: string }) => m.role === 'tool').length))
    checks.replayZeroBlocks = blocked === 0 && forwarded > 0
    checks.replayExercisedToolResults = toolResults >= 3
  }

  // 5. Negative self-test on a captured request.
  const sample = capture.base.at(-1)!
  // A real foreign task can share lines with a task in flight. Use a synthetic marker,
  // not held-out/sealed data, so this probe is guaranteed to exercise the rejection.
  const foreignLine = 'synthetic foreign fixture ' + digest('alaira-egress-negative:' + plan.digest)
  const mutated = (mutate: (body: any) => void) => { const body = JSON.parse(sample); mutate(body); return JSON.stringify(body) }
  const rejects = (raw: string) => evaluatePolicy(parseOutboundRequest(raw, instructions), scopeFor(firstTask, 'base')).length > 0
  checks.rejectsExtraUserMessage = rejects(mutated(b => b.messages.push({ role: 'user', content: 'Also do: ' + foreignLine })))
  checks.rejectsForeignToolResult = rejects(mutated(b => b.messages.push({ role: 'tool', tool_call_id: 'x', content: foreignLine })))
  checks.rejectsLocalPath = rejects(mutated(b => b.messages.push({ role: 'assistant', content: root })))
  checks.rejectsChangedTools = rejects(mutated(b => b.tools.pop()))
  checks.rejectsChangedSkillDescription = rejects(mutated(b => {
    const m = b.messages.find((m: any) => m.role === 'user' && JSON.stringify(m.content).includes('<available_skills>'))
    if (m) {
      const append = (text: string) => text.replace('</available_skills>', 'unexpected catalog text\n</available_skills>')
      if (typeof m.content === 'string') m.content = append(m.content)
      else m.content = m.content.map((part: any) => typeof part.text === 'string' ? { ...part, text: append(part.text) } : part)
    } else b.messages.push({ role: 'user', content: foreignLine })
  }))

  // 6. Outbound manifest.
  const inheritedSources = inheritedDocs(root, join(dir, 'preflight-capture-work'), reminders(B, 'inherited-instructions').join('\n'))
  const describeSkills = (r: OutboundRequest) => [...skills(r)].sort().map(s => ({ id: s, source: existsSync(join(root, '.agents/skills', s)) ? 'repo:.agents/skills' : 'bundled-with-dsh' }))
  const manifest = {
    planDigest: plan.digest, provider: plan.pins.provider ?? 'openrouter.ai', model: plan.model, partition: plan.partition,
    tasks: plan.tasks.map(id => ({ id, instructionsSha256: digest(task(id).manifest.input.instructions), fixtures: Object.entries(task(id).manifest.input.fixtures).sort(([a], [b]) => a.localeCompare(b)).map(([path, data]) => ({ path, sha256: digest(data) })) })),
    systemPrompt: { sha256: B.systemDigest, bytes: B.systemBytes },
    tools: { base: B.toolSchemas, candidate: C.toolSchemas },
    sessionContext: reminders(B, 'session-context').map(text => ({ sha256: digest(text), bytes: Buffer.byteLength(text) })),
    byArm: {
      base: { inheritedInstructions: { sources: inheritedSources, bytes: Buffer.byteLength(reminders(B, 'inherited-instructions').join('')), hashes: reminders(B, 'inherited-instructions').map(digest) }, skills: describeSkills(B), catalogHashes: reminders(B, 'skill-catalog').map(digest) },
      candidate: { inheritedInstructions: { sources: plan.change.contextBoundary ? [] : inheritedSources, bytes: Buffer.byteLength(reminders(C, 'inherited-instructions').join('')), hashes: reminders(C, 'inherited-instructions').map(digest) }, skills: describeSkills(C), catalogHashes: reminders(C, 'skill-catalog').map(digest) },
    },
    toolResults: 'only lines derived from the fixtures of the task in flight, tool wrapper lines and tool error notices',
    neverSent: ['other tasks or partitions (sealed never runs)', 'API keys', 'local paths', 'home folder', 'user name', 'clock and time zone'],
  }
  const manifestDigest = digest(JSON.stringify(manifest))
  writeFileSync(join(dir, 'outbound-manifest.json'), JSON.stringify({ ...manifest, manifestDigest }, null, 2))
  const passed = Object.values(checks).every(Boolean)
  writeFileSync(join(dir, 'preflight.json'), JSON.stringify({ planDigest: plan.digest, at: new Date().toISOString(), passed, checks, manifestDigest,
    firstRequestBytes: { base: Buffer.byteLength(capture.base[0]!), candidate: Buffer.byteLength(capture.candidate[0]!) } }, null, 2))
  return { checks, passed, manifestDigest, scopeFor }
}

/** A scope that authorizes nothing: in audit mode it records every deviation while the loopback model answers. */
function captureScope(task: string, arm: Arm, instructions: string, forbidden: ForbiddenContent): EgressScope {
  return { task, arm, instructions, model: '', maxTokens: -1, toolsDigest: '', systemDigest: '', reminders: {}, skills: new Set(),
    fixtures: new FixtureIndex({}), forbidden }
}

/** Repository instruction files whose text appears in the inherited-instructions reminder (searched up from the work tree). */
function inheritedDocs(root: string, from: string, reminder: string): string[] {
  const found: string[] = []
  for (let d = from; d.startsWith(root) && d !== dirname(d); d = dirname(d)) {
    for (const name of ['AGENTS.md', 'AGENTS.override.md', 'CLAUDE.md']) {
      const path = join(d, name)
      if (!existsSync(path)) continue
      const firstLine = readFileSync(path, 'utf8').split('\n').find(l => l.trim().length > 10)
      if (firstLine && reminder.includes(firstLine.trim())) found.push(path.slice(root.length + 1).replace(/\\/g, '/'))
    }
  }
  return found
}
