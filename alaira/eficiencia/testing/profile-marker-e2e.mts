/**
 * End-to-end check that a change made only in the DSH profile reaches the provider, through real DSH, the audited
 * bridge and the egress proxy, with a loopback stand-in model. Two turns per arm:
 *   turn 1: the stand-in asks for `read` with known arguments; DSH must execute it exactly once;
 *   turn 2: the request must carry that tool result and the history; the egress control runs again.
 * Base and candidate profiles differ only by a marker line in userland/prompts/base.txt. The effective requests are
 * compared: the marker must be in the candidate's system message on both turns, and nothing else may differ.
 * No key is read and no provider is contacted.
 *
 *   node --experimental-transform-types --no-warnings alaira/eficiencia/testing/profile-marker-e2e.mts
 */
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, userInfo } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadTaskCatalog } from '../../../alaira-core/src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../../alaira-core/src/tasks/partitions.ts'
import { EgressProxy } from '../egress/proxy.ts'
import { evaluatePolicy, type EgressScope } from '../egress/policy.ts'
import { FixtureIndex } from '../egress/provenance.ts'
import { digest, parseOutboundRequest } from '../egress/request.ts'
import { EvaluationEnvironment } from '../round/environment.ts'

const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const MODEL = 'stealth/tinsel-alpha'
const MARKER = 'ZX-DSH-PROFILE-MARKER-41c7'
const dir = mkdtempSync(join(root, '.runtime/efficiency/profile-marker-e2e-'))

const catalog = loadTaskCatalog(join(root, 'alaira-core/catalogs/agent-v1-hard'))
const split = splitTaskCatalog(catalog, { seed: 'agent-v1-hard' })
const task = catalog.list().find(t => t.manifest.id === split.heldIn.tasks[0]!.id)!
const instructions = task.manifest.input.instructions as string
const fixtures = task.manifest.input.fixtures as Record<string, string>
const file = Object.keys(fixtures).sort()[0]!
const readArgs = JSON.stringify({ file_path: file, limit: 2 })

/** Stand-in: turn 1 asks for one `read` with known arguments; once a tool result is present, it answers. */
async function standIn() {
  const requests: string[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer)
    const raw = Buffer.concat(chunks).toString('utf8'); requests.push(raw)
    const body = JSON.parse(raw)
    const turn = body.messages.filter((m: any) => m.role === 'assistant' && m.tool_calls?.length).length
    const base = { id: 'e2e', object: 'chat.completion.chunk', created: 1, model: body.model }
    const row = (x: object) => res.write('data: ' + JSON.stringify(x) + '\n\n')
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    if (turn === 0) {
      row({ ...base, choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: 'call_e2e_1', type: 'function', function: { name: 'read', arguments: readArgs } }] }, finish_reason: null }] })
      row({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })
    } else {
      row({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: '{}' }, finish_reason: null }] })
      row({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })
    }
    res.end('data: [DONE]\n\n')
  })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  return { url: `http://127.0.0.1:${(server.address() as any).port}/v1`, requests, close: () => { server.closeAllConnections(); server.close() } }
}

/** A profile directory: the shipped base profile, optionally with the marker appended to its prompt. */
function profile(name: string, marker: boolean): string {
  const target = join(dir, 'profile-' + name)
  cpSync(join(root, 'alaira/campanas/dsh-api-v1/base'), target, { recursive: true })
  const prompt = join(target, 'userland/prompts/base.txt')
  if (marker) writeFileSync(prompt, readFileSync(prompt, 'utf8').trimEnd() + '\n' + MARKER + '\n')
  return target
}

const seed: EgressScope = { task: task.manifest.id, arm: 'base', instructions, model: MODEL, maxTokens: 4096, toolsDigest: '', systemDigest: '',
  reminders: {}, skills: new Set(), fixtures: new FixtureIndex(fixtures),
  forbidden: { strings: [root, homedir(), userInfo().username, '.env.local', 'sk-or-'].flatMap(s => [s, s.replace(/\\/g, '/')]).filter(s => s.length > 3), patterns: [/Time sampled/] } }

async function arm(name: 'base' | 'candidate') {
  const armDir = join(dir, name); mkdirSync(armDir)
  const environment = new EvaluationEnvironment({ root, dir: armDir, model: MODEL, maxOutput: 4096, taskDeadlineMs: 300_000,
    baseDirectory: profile(name, name === 'candidate'), baseComponents: { contextBoundary: true }, change: {} })
  const run = async (tag: string, mode: 'audit' | 'enforce', scope: EgressScope) => {
    const model = await standIn()
    const proxy = await new EgressProxy({ upstream: model.url, key: 'loopback', log: join(armDir, tag + '.egress.jsonl'), mode }).start()
    try {
      const sdk = environment.bind(proxy.url, tag)
      const { result, report } = await proxy.within(scope, () => sdk.evaluate(task, 'base'))
      return { requests: [...model.requests], report, observation: sdk.lastObservation() as any, result }
    } finally { proxy.close(); model.close() }
  }
  const audit = await run(name, 'audit', seed)
  assert.equal(audit.result.status, 'fulfilled', `${name}: evaluation did not finish`)
  return { ...audit, run }
}

/** The enforced scope an official route derives from an arm's own first captured request (as the preflight does). */
function scopeFrom(raw: string, fixtureIndex: FixtureIndex): EgressScope {
  const p1 = parseOutboundRequest(raw, instructions)
  const reminders = (kind: string) => new Set(p1.user.filter(m => m.kind === kind).map(m => m.text))
  return { ...seed, fixtures: fixtureIndex, toolsDigest: p1.toolsDigest, systemDigest: p1.systemDigest, staticOptionsDigest: p1.staticOptionsDigest,
    reminders: { 'session-context': reminders('session-context'), 'inherited-instructions': reminders('inherited-instructions') },
    skills: new Set(p1.user.flatMap(m => m.skills ?? [])), skillCatalogs: reminders('skill-catalog') }
}

const base = await arm('base')
const candidate = await arm('candidate')
const checks: Record<string, boolean> = {}
const presentedPaths: Record<string, string | null> = {}
const system = (raw: string) => JSON.parse(raw).messages.filter((m: any) => m.role === 'system').map((m: any) => JSON.stringify(m.content)).join('\n')
const withoutSystem = (raw: string) => { const b = JSON.parse(raw); b.messages = b.messages.filter((m: any) => m.role !== 'system'); return JSON.stringify(b) }
for (const [name, run] of Object.entries({ base, candidate })) {
  const [first, second] = run.requests.map(r => JSON.parse(r))
  checks[`${name}: two requests reached the stand-in`] = run.requests.length === 2
  checks[`${name}: the egress control saw both requests`] = run.report.forwarded === 2 && run.report.captured.length === 2
  checks[`${name}: the bytes the stand-in received are the bytes the control checked`] = JSON.stringify(run.report.captured) === JSON.stringify(run.requests)
  checks[`${name}: DSH executed read exactly once`] = run.observation?.calls === 1 && run.observation?.results === 1 && run.observation?.toolCounts?.read?.calls === 1 && Object.keys(run.observation?.toolCounts ?? {}).length === 1
  const toolMessages = second?.messages.filter((m: any) => m.role === 'tool') ?? []
  const call = second?.messages.find((m: any) => m.role === 'assistant' && m.tool_calls?.length)?.tool_calls?.[0]
  checks[`${name}: turn 2 carries the call with its exact arguments`] = call?.id === 'call_e2e_1' && call?.function?.name === 'read' && call?.function?.arguments === readArgs
  checks[`${name}: turn 2 carries exactly one result for that call`] = toolMessages.length === 1 && toolMessages[0].tool_call_id === 'call_e2e_1'
  const parsed = parseOutboundRequest(run.requests[1]!, instructions)
  const presented = /^<path>([^\r\n]*)<\/path>/.exec(parsed.toolResults[0] ?? '')?.[1]
  presentedPaths[name] = presented ?? null
  checks[`${name}: the tool result is a READ of the requested fixture`] = seed.fixtures.foreignLines(parsed.toolResults[0] ?? 'missing').length === 0 &&
    presented?.replace(/\\/g, '/').replace(/^\.\//, '') === file
  checks[`${name}: turn 2 history extends turn 1`] = JSON.stringify(second?.messages.slice(0, first.messages.length)) === JSON.stringify(first.messages)
  // Re-run the policy offline with this arm's own pinned digests: both turns must be in scope.
  const scope = scopeFrom(run.requests[0]!, seed.fixtures)
  checks[`${name}: both turns pass the egress policy`] = run.requests.every(r => evaluatePolicy(parseOutboundRequest(r, instructions), scope).length === 0)
}

// Enforced route: each arm under the scope derived from its own capture. Nothing leaves without passing the policy.
const enforced: Record<string, Awaited<ReturnType<typeof base.run>>> = {}
for (const [name, captured] of Object.entries({ base, candidate })) {
  const scope = scopeFrom(captured.requests[0]!, seed.fixtures)
  const run = enforced[name] = await captured.run(name + '-enforce', 'enforce', scope)
  checks[`enforce ${name}: finished with two forwarded and none blocked`] = run.result.status === 'fulfilled' && run.report.forwarded === 2 && run.report.blocked === 0 && run.requests.length === 2
  checks[`enforce ${name}: DSH executed read exactly once`] = run.observation?.calls === 1 && run.observation?.results === 1
  checks[`enforce ${name}: same requests as the audited run`] = JSON.stringify(run.requests) === JSON.stringify(captured.requests)
}
const markerLine = new RegExp('\\\\n' + MARKER, 'g') // the appended line, as it appears JSON-escaped in the body
for (const turn of [0, 1]) {
  const c = enforced.candidate!.requests[turn]!, b = enforced.base!.requests[turn]!
  checks[`enforce turn ${turn + 1}: marker only in the candidate's system message`] = system(c).includes(MARKER) && !withoutSystem(c).includes(MARKER) && !b.includes(MARKER)
  checks[`enforce turn ${turn + 1}: removing the marker line makes the full requests identical`] = c.replace(markerLine, '') === b
}

// Block before send: the read result in turn 2 is out of scope (the scope's copy of that fixture differs).
// The proxy must refuse turn 2, so the stand-in receives exactly one request.
const tampered = new FixtureIndex({ ...fixtures, [file]: 'out-of-scope content ' + digest(MARKER) + '\n' })
for (const [name, captured] of Object.entries({ base, candidate })) {
  const run = await captured.run(name + '-tampered', 'enforce', scopeFrom(captured.requests[0]!, tampered))
  const rules = [...new Set(run.report.violations.map(v => v.rule))]
  checks[`tampered ${name}: the stand-in received exactly one request`] = run.requests.length === 1
  checks[`tampered ${name}: the proxy logged the refusal as tool provenance`] = run.report.blocked === 1 && run.report.forwarded === 1 && rules.length === 1 && rules[0] === 'tool-provenance'
  checks[`tampered ${name}: the refusal names tool and call, not content`] = run.report.violations.every(v => /tool read, call call_e2e_1, class read/.test(v.reason) && !v.reason.includes('out-of-scope'))
}
for (const turn of [0, 1]) {
  checks[`turn ${turn + 1}: marker in the candidate's system message`] = system(candidate.requests[turn]!).includes(MARKER)
  checks[`turn ${turn + 1}: marker absent from the base`] = !base.requests[turn]!.includes(MARKER)
  checks[`turn ${turn + 1}: marker only in the system message`] = !withoutSystem(candidate.requests[turn]!).includes(MARKER)
  checks[`turn ${turn + 1}: arms identical outside the system message`] = withoutSystem(base.requests[turn]!) === withoutSystem(candidate.requests[turn]!)
}
const summary = { dir, task: task.manifest.id, file, presentedPaths, checks, passed: Object.values(checks).filter(Boolean).length, of: Object.keys(checks).length,
  requestBytes: { base: base.requests.map(r => r.length), candidate: candidate.requests.map(r => r.length) } }
writeFileSync(join(dir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n')
console.log(JSON.stringify(summary, null, 2))
process.exitCode = summary.passed === summary.of ? 0 : 1
