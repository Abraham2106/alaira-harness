/**
 * Help component plugins (budgetMeter, exitCheck) on a fake plugin context (MOCK: no model, no DeepSeek Harness).
 * The hooks are the ones DSH dispatches: `llm/stream`, `session/event`, `agent/pre-step` and `agent/turn-stopping`.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from '../harness.ts'

const meter = await import('../../hosts-patches/budget-meter.mjs')
const check = await import('../../hosts-patches/exit-check.mjs')
const v3 = await import('../../hosts-patches/sdk-workspace-evaluation-policy-v3.mjs')

type Hook = (...args: any[]) => any
const digest = (file: string) => createHash('sha256')
  .update(readFileSync(fileURLToPath(new URL('../../hosts-patches/' + file, import.meta.url)))).digest('hex')
const METER_SHA = digest('budget-meter.mjs'), CHECK_SHA = digest('exit-check.mjs')

/** One fake DSH host: the plugins under test share its hooks, its current initiator and one evaluation agent. */
function host() {
  const hooks = new Map<string, Hook[]>()
  let initiator: any
  const on = (name: string, fn: Hook) => { hooks.set(name, [...hooks.get(name) ?? [], fn]) }
  const ctx = {
    effect() {},
    on,
    inject(_deps: string[], fn: Hook) { fn({ on }) },
    provide(name: string, value: unknown) { (ctx as any)[name] = value },
    get(name: string) { return name === 'agents' ? { currentInitiator: () => initiator } : undefined },
    alairaToolPolicy: { async admitEvaluation() { return { readAudit: async () => undefined, revoke() {} } } },
  }
  const controller = new AbortController()
  const steered: any[] = []
  const cancelled: unknown[] = []
  const session = { id: 'evaluation', header: { origin: 'root' } }
  const agent = { session, steer(message: unknown) { steered.push(message) }, cancel(cause: unknown) { cancelled.push(cause); controller.abort(cause) } }
  const hook = (name: string) => hooks.get(name) ?? []
  /** One model call: usage first, then the committed assistant message the agent loop would log. */
  const call = async (usage: object | undefined, answer: { tools?: boolean, finish?: string, interrupted?: boolean } = {}) => {
    initiator = agent
    const source = async function* () {
      if (usage !== undefined) yield { type: 'usage', usage }
      yield { type: 'finish', reason: { kind: answer.finish ?? (answer.tools ? 'tool-calls' : 'stop') } }
    }
    let stream: () => AsyncIterable<unknown> = source
    for (const fn of hook('llm/stream')) { const inner = stream; stream = () => fn({}, inner) }
    for await (const _chunk of stream()) { /* drain */ }
    initiator = undefined
    const content = answer.tools ? [{ type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' }] : [{ type: 'text', text: 'answer' }]
    const event = { type: 'assistant/message', data: { message: { content }, stream: [{ type: 'chunk', time: 0, chunk: { type: 'finish', reason: { kind: answer.finish ?? (answer.tools ? 'tool-calls' : 'stop') } } }],
      ...(answer.interrupted ? { interrupted: true } : {}) } }
    for (const fn of hook('session/event')) fn(session, event)
  }
  /** The pre-step waterfall with DSH's default as its innermost `next`. */
  const preStep = async (messages: unknown[]) => {
    let next = async () => ({ kind: 'enter', messages })
    for (const fn of hook('agent/pre-step')) { const inner = next; next = () => fn({ agent, messages, turn: 1, step: 1, signal: controller.signal }, inner) }
    return (await next()) as { kind: string, messages: any[] }
  }
  const stopping = async () => { for (const fn of hook('agent/turn-stopping')) await fn({ agent, turn: 1, signal: controller.signal }) }
  const request = () => hook('agent/request')[0]!({ agent, signal: controller.signal }, async () => 'dispatched')
  return { ctx, hooks, agent, session, steered, cancelled, call, preStep, stopping, request }
}

const user = { role: 'user', id: 'prompt', content: [{ type: 'text', text: 'task' }], source: { kind: 'user' } }
const noteText = (decision: { messages: any[] }) => decision.messages.slice(1).map(message => message.content[0].text)

it('budgetMeter adds one fixed note to every step that runs, counting input tokens exactly as workspace policy v3', async () => {
  const run = host()
  v3.apply(run.ctx, { inputTokenBudget: 10 })
  meter.apply(run.ctx, { sha256: METER_SHA, inputTokenBudget: 10 })
  await (run.ctx as any).sdkEvaluationPolicy.admit(run.agent)
  const first = await run.preStep([user])
  expect(first.messages[0]).toBe(user)
  expect(noteText(first)).toEqual([meter.budgetMeterText(0, 10)])
  expect(first.messages[1]).toMatchObject({ role: 'user', source: { kind: meter.BUDGET_METER_SOURCE, form: 'notice' } })
  expect(Object.isFrozen(first.messages[1])).toBe(true)
  // A tool step: the next step has no new input but runs, so it gets the note with v3's count.
  await run.call({ inputTokens: 6, outputTokens: 2 }, { tools: true })
  expect(noteText({ messages: [user, ...(await run.preStep([])).messages] })).toEqual([meter.budgetMeterText(6, 10)])
  expect(await run.request()).toBe('dispatched')
  // Uncached, cache read and cache write count; output does not: 6 + 3 + 2 + 1 = 12, past 10.
  await run.call({ inputTokens: 3, outputTokens: 1, cacheReadTokens: 2, cacheWriteTokens: 1 }, { tools: true })
  const past = await run.preStep([])
  expect(past.messages.map(message => message.content[0].text)).toEqual([meter.budgetMeterText(12, 10)])
  expect(meter.budgetMeterText(12, 10)).toContain('12 of 10 used, 0 left')
  // v3 stops that request before dispatch, so the note never reaches a model call.
  expect(await run.request().then(() => 'dispatched', (reason: unknown) => reason)).toEqual({ kind: 'hook', reason: v3.TOKEN_BUDGET_STOP })
})

it('budgetMeter leaves an empty batch after a final answer alone, so the turn still closes', async () => {
  const run = host()
  meter.apply(run.ctx, { sha256: METER_SHA, inputTokenBudget: 100 })
  await run.call({ inputTokens: 4, outputTokens: 1 })
  expect((await run.preStep([])).messages).toEqual([])
  // Steering after that answer (exitCheck, for one) is input, so its step gets the note.
  expect(noteText({ messages: [user, ...(await run.preStep([{ ...user, id: 'steer' }])).messages.slice(1)] })).toEqual([meter.budgetMeterText(4, 100)])
  // A stream without a usage report adds nothing, as in v3.
  await run.call(undefined, { tools: true })
  expect(noteText({ messages: [user, ...(await run.preStep([])).messages] })).toEqual([meter.budgetMeterText(4, 100)])
})

it('budgetMeter text parses back only when it is exactly the rendered note', () => {
  const text = meter.budgetMeterText(1234, 60_000)
  expect(text).toBe('<system-reminder>\nTask input-token budget: 1234 of 60000 used, 58766 left. Every model request counts the whole'
    + ' conversation again. Once usage passes the budget no further request is sent, so give your final answer before it runs out.\n</system-reminder>')
  expect(meter.parseBudgetMeterText(text)).toEqual({ used: 1234, budget: 60_000 })
  for (const forged of [text.replace('58766', '58767'), text + ' ', text.replace('Task', 'task'), text.replace('60000', '0'), 42]) {
    expect(meter.parseBudgetMeterText(forged)).toBeUndefined()
  }
})

it('budgetMeter refuses a row without its exact digest and budget', () => {
  const run = host()
  for (const config of [undefined, {}, { sha256: METER_SHA }, { sha256: METER_SHA, inputTokenBudget: 0 }, { sha256: METER_SHA, inputTokenBudget: '10' },
    { sha256: METER_SHA, inputTokenBudget: 10, text: 'x' }]) {
    expect(() => meter.apply(run.ctx, config)).toThrow('config needs exactly sha256')
  }
  expect(() => meter.apply(run.ctx, { sha256: CHECK_SHA, inputTokenBudget: 10 })).toThrow('plugin bytes differ from the profile patch digest')
  expect(run.hooks.size).toBe(0)
})

it('exitCheck steers one fixed reminder when the turn stops on a final answer, once per task', async () => {
  const run = host()
  check.apply(run.ctx, { sha256: CHECK_SHA })
  await run.stopping()
  expect(run.steered).toEqual([])
  await run.call({ inputTokens: 5, outputTokens: 1 }, { tools: true })
  await run.stopping()
  expect(run.steered).toEqual([])
  await run.call({ inputTokens: 5, outputTokens: 1 })
  await run.stopping()
  expect(run.steered).toHaveLength(1)
  expect(run.steered[0]).toMatchObject({ role: 'user', content: [{ type: 'text', text: check.EXIT_CHECK_TEXT }], source: { kind: check.EXIT_CHECK_SOURCE, form: 'notice' } })
  expect(check.EXIT_CHECK_TEXT).toContain('reply with your complete final answer again')
  await run.call({ inputTokens: 6, outputTokens: 1 })
  await run.stopping()
  expect(run.steered).toHaveLength(1)
})

it('exitCheck stays quiet after a cut or interrupted reply, for a subagent and on an aborted turn', async () => {
  for (const answer of [{ finish: 'max-tokens' }, { interrupted: true }]) {
    const run = host()
    check.apply(run.ctx, { sha256: CHECK_SHA })
    await run.call({ inputTokens: 1, outputTokens: 1 }, answer)
    await run.stopping()
    expect(run.steered).toEqual([])
  }
  const child = host()
  check.apply(child.ctx, { sha256: CHECK_SHA })
  child.session.header.origin = 'subagent'
  await child.call({ inputTokens: 1, outputTokens: 1 })
  await child.stopping()
  expect(child.steered).toEqual([])
  const aborted = host()
  check.apply(aborted.ctx, { sha256: CHECK_SHA })
  await aborted.call({ inputTokens: 1, outputTokens: 1 })
  aborted.agent.cancel({ kind: 'user' })
  await aborted.stopping()
  expect(aborted.steered).toEqual([])
})

it('exitCheck with a budget skips the reminder when one more request of the last size would pass it', async () => {
  const room = host()
  check.apply(room.ctx, { sha256: CHECK_SHA, inputTokenBudget: 20 })
  await room.call({ inputTokens: 5, outputTokens: 1 }, { tools: true })
  await room.call({ inputTokens: 7, cacheReadTokens: 3, outputTokens: 1 })
  // 5 + 10 used and 10 for the last call: 25 would pass 20.
  await room.stopping()
  expect(room.steered).toEqual([])
  const fits = host()
  check.apply(fits.ctx, { sha256: CHECK_SHA, inputTokenBudget: 25 })
  await fits.call({ inputTokens: 5, outputTokens: 1 }, { tools: true })
  await fits.call({ inputTokens: 7, cacheReadTokens: 3, outputTokens: 1 })
  await fits.stopping()
  expect(fits.steered).toHaveLength(1)
  // Without a budget it does not meter at all.
  const plain = host()
  check.apply(plain.ctx, { sha256: CHECK_SHA })
  expect(plain.hooks.has('llm/stream')).toBe(false)
  for (const config of [{}, { sha256: CHECK_SHA, inputTokenBudget: 0 }, { sha256: CHECK_SHA, extra: true }]) {
    expect(() => check.apply(host().ctx, config)).toThrow('config needs exactly sha256')
  }
  expect(() => check.apply(host().ctx, { sha256: METER_SHA })).toThrow('plugin bytes differ from the profile patch digest')
})

it('without help components the isolated audit launches the canonical profile bytes and the same patch list, budget or not', async () => {
  const { mkdir, mkdtemp, readFile, readdir, rm, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join, relative } = await import('node:path')
  const { onTestFinished } = await import('../harness.ts')
  const { IsolatedDshPolicyAudit } = await import('../../src/hosts/dsh-sdk/isolated-audit.ts')
  const { profilePatchText } = await import('../../src/hosts/dsh-sdk/profile-patch.ts')
  const root = await mkdtemp(join(tmpdir(), 'alaira-help-isolated-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const fixture = join(root, 'fixture.mjs')
  await writeFile(fixture, 'export {}\n')
  const base = { auditModule: fixture, policyModule: fixture, lockedBridge: fixture, sdkServer: fixture, revision: 'fixture', maxRecords: 100 }
  const signal = new AbortController().signal
  let jobs = 0
  const prepare = async (budget: number | undefined, text: string) => {
    const job = join(root, String(jobs++))
    await mkdir(job)
    const audit = new IsolatedDshPolicyAudit(fixture, { ...base, ...(budget === undefined ? {} : { inputTokenBudget: budget }) })
    const patches = await audit.prepare(job, [], signal, text)
    return { names: patches.map(path => relative(job, path)), files: (await readdir(job)).sort(), profile: await readFile(patches[0]!, 'utf8') }
  }
  for (const components of [{}, { contextBoundary: true as const }, { tools: ['read'] }, { tools: ['read'], systemPrompt: 'minimal' as const }]) {
    const text = profilePatchText('p', components)
    for (const budget of [undefined, 60_000]) {
      const prepared = await prepare(budget, text)
      // The pre-help patch list: the profile, then the host audit overlay, and nothing else written.
      expect(prepared.names).toEqual(['profile.cordis.patch.yml', 'isolated-audit.cordis.patch.yml'])
      expect(prepared.files).toEqual(['isolated-audit.cordis.patch.yml', 'profile.cordis.patch.yml'])
      expect(prepared.profile).toBe(text)
    }
  }
  // With help components the profile gains the host budget and the plugin paths, and only the help rows change.
  const help = profilePatchText('p', { budgetMeter: true, exitCheck: true })
  const budgeted = await prepare(60_000, help)
  const absolute = (file: string) => JSON.stringify(fileURLToPath(new URL('../../hosts-patches/' + file, import.meta.url)))
  expect(budgeted.profile).toBe(help.replace(/(        sha256: "[a-f0-9]{64}")\n/g, '$1\n        inputTokenBudget: 60000\n')
    .replace('"alaira-core/hosts-patches/budget-meter.mjs"', absolute('budget-meter.mjs'))
    .replace('"alaira-core/hosts-patches/exit-check.mjs"', absolute('exit-check.mjs')))
  await expect(prepare(undefined, help)).rejects.toThrow('budgetMeter needs a campaign with a per-task token budget')
})

it('two checkouts at different paths give a help profile the same identity; only the launched patch names the path', async () => {
  const { copyFile, mkdir, mkdtemp, readFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const { onTestFinished } = await import('../harness.ts')
  const { profilePatchText } = await import('../../src/hosts/dsh-sdk/profile-patch.ts')
  const sources = { patch: fileURLToPath(new URL('../../src/hosts/dsh-sdk/profile-patch.ts', import.meta.url)),
    hosts: fileURLToPath(new URL('../../hosts-patches/', import.meta.url)) }
  // Each checkout copies the module and both help plugins at their repo layout, so each resolves its own plugin paths.
  const checkout = async (name: string) => {
    const root = await mkdtemp(join(tmpdir(), `alaira-checkout-${name}-`))
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const core = join(root, 'alaira-core')
    await mkdir(join(core, 'src', 'hosts', 'dsh-sdk'), { recursive: true })
    await mkdir(join(core, 'hosts-patches'))
    await copyFile(sources.patch, join(core, 'src', 'hosts', 'dsh-sdk', 'profile-patch.ts'))
    for (const file of ['budget-meter.mjs', 'exit-check.mjs']) await copyFile(join(sources.hosts, file), join(core, 'hosts-patches', file))
    const module: typeof import('../../src/hosts/dsh-sdk/profile-patch.ts') = await import(pathToFileURL(join(core, 'src', 'hosts', 'dsh-sdk', 'profile-patch.ts')).href)
    return { root, core, module }
  }
  const a = await checkout('a'), b = await checkout('b')
  const signal = new AbortController().signal
  // Help components only: the boundary and tool-surface rows still name machine paths, which is outside this check.
  for (const components of [{ exitCheck: true as const }, { budgetMeter: true as const }, { budgetMeter: true as const, exitCheck: true as const }]) {
    const text = a.module.profilePatchText('p', components)
    // The identity: same bytes from both checkouts and this one, with no machine path and with each plugin's digest.
    expect(b.module.profilePatchText('p', components)).toBe(text)
    expect(profilePatchText('p', components)).toBe(text)
    for (const { root } of [a, b]) expect(text).not.toContain(root)
    expect(text).not.toContain(tmpdir())
    if (components.exitCheck) expect(text).toContain('      name: "alaira-core/hosts-patches/exit-check.mjs"\n      inject: [agents]\n      config:\n        sha256: '
      + JSON.stringify(digest('exit-check.mjs')))
    // Launching: each checkout names its own plugin by absolute path and refuses the other's forged form.
    for (const { root, core, module } of [a, b]) {
      const job = await mkdtemp(join(root, 'job-'))
      const written = await readFile(await module.writeCanonicalProfilePatch(job, text, signal, { inputTokenBudget: 1000 }), 'utf8')
      expect(written).toContain(`      name: ${JSON.stringify(join(core, 'hosts-patches', components.exitCheck ? 'exit-check.mjs' : 'budget-meter.mjs'))}`)
      expect(written).not.toContain('alaira-core/hosts-patches/')
      const forged = await mkdtemp(join(root, 'forged-'))
      await expect(module.writeCanonicalProfilePatch(forged, written, signal, { inputTokenBudget: 1000 })).rejects.toThrow('canonical prompt profile')
    }
  }
})
