import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classifyUserMessage, digest, parseOutboundRequest } from './request.ts'
import { FixtureIndex } from './provenance.ts'
import { evaluatePolicy, type EgressScope } from './policy.ts'
import { classifyRateLimit, retryAfterSeconds } from './rate-limit.ts'
import { EgressAuditModeError, EgressProxy } from './proxy.ts'
import { CREDENTIAL_MARKERS, CREDENTIAL_PATTERNS } from './upstream.ts'
import { startScriptedToolModel } from '../testing/scripted-model.mjs'

const instructions = 'Begin at conf/a.conf and report the totals as JSON.'
const fixtures = { 'conf/a.conf': 'include: conf/b.conf\nalpha = 1\n', 'conf/b.conf': 'beta = 2\n' }
const tools = [{ type: 'function', function: { name: 'read' } }]
const system = [{ role: 'system', content: 'You are a coding agent.' }]
const session = '<system-reminder>\nThe following information describes your current session:\n\nCurrent working directory: ".".\n</system-reminder>'
const catalog = (skills: string[]) => '<system-reminder>\nA skill is a reusable set of task-specific instructions. The following skills are available in this session:\n\n<available_skills>\n'
  + skills.map(s => `- \`${s}\`: does ${s}.`).join('\n') + '\n</available_skills>\n</system-reminder>'
const body = (extra: object[] = [], over: object = {}) => JSON.stringify({ model: 'm', max_tokens: 4096, tools,
  messages: [...system, { role: 'user', content: instructions }, { role: 'user', content: session }, { role: 'user', content: catalog(['office']) }, ...extra], ...over })
const scope: EgressScope = { task: 't', arm: 'candidate', instructions, model: 'm', maxTokens: 4096,
  toolsDigest: digest(JSON.stringify(tools)), systemDigest: digest(JSON.stringify(system)),
  reminders: { 'session-context': new Set([session]) }, skills: new Set(['office']), fixtures: new FixtureIndex(fixtures),
  forbidden: { strings: ['C:\\repo', ...CREDENTIAL_MARKERS], patterns: [...CREDENTIAL_PATTERNS, /Time sampled/] } }
const check = (raw: string) => evaluatePolicy(parseOutboundRequest(raw, instructions), scope).map(v => v.rule)

const vercelToken = 'vck_' + 'aB09'.repeat(6)
const openRouterToken = 'sk-or-v1-' + 'cD23'.repeat(6)
const exactKey = 'fake-key-with-a-different-shape'

test('credential rules allow bare prefixes and short identifiers and block tokens and literal markers', () => {
  for (const text of ['The vck_ and sk-or-v1- prefixes.', 'track_vck_x', 'check_sk-or-v1-x']) {
    assert.deepEqual(check(body([{ role: 'assistant', content: text }])), [])
  }
  for (const text of [vercelToken, openRouterToken, ...CREDENTIAL_MARKERS]) {
    assert.deepEqual(check(body([{ role: 'assistant', content: text }])), ['forbidden-content'])
  }
  const escaped = body([{ role: 'assistant', content: vercelToken }]).replace('vck_', '\\u0076ck_')
  assert.deepEqual(check(escaped), ['forbidden-content'])
  const request = parseOutboundRequest(body([{ role: 'assistant', content: exactKey }]), instructions)
  const forbidden = { ...scope.forbidden, strings: [exactKey] }
  assert.deepEqual(evaluatePolicy(request, { ...scope, forbidden }), [{ rule: 'forbidden-content', reason: 'forbidden string #0' }])
})

test('user messages are classified by kind, catalogs by entry', () => {
  assert.equal(classifyUserMessage(instructions, instructions).kind, 'instructions')
  assert.equal(classifyUserMessage(session, instructions).kind, 'session-context')
  assert.deepEqual(classifyUserMessage(catalog(['a-b', 'office']), instructions).skills, ['a-b', 'office'])
  assert.equal(classifyUserMessage('read ../other', instructions).kind, 'unknown')
})

test('provenance: fixture content, numbered and located lines, listings, wrappers and tool errors are in scope', () => {
  const index = new FixtureIndex(fixtures)
  for (const line of ['alpha = 1', '     2\talpha = 1', '2: alpha = 1', 'conf/a.conf:2: alpha = 1', 'conf/b.conf', 'conf', './conf/a.conf',
    '<path>conf/a.conf</path>', '<type>file</type>', '<content>', '(End of file - total 2 lines)', 'Permission denied: path outside the workspace']) {
    assert.notEqual(index.classify(line), 'foreign', line)
  }
  for (const line of ['gamma = 3', '<path>C:/Windows/win.ini</path>', 'secret from another task']) assert.equal(index.classify(line), 'foreign', line)
})

test('Windows GREP replay checks the exact fixture file and line', () => {
  const index = new FixtureIndex(fixtures)
  const header = 'Found 2 matches\r\n\r\n'
  assert.deepEqual(index.foreignLines(header + '.\\conf\\a.conf\r\nLine 2: alpha = 1\r\n\r\n.\\conf\\b.conf\r\nLine 1: beta = 2'), [])
  assert.deepEqual(index.foreignLines('Found 1 match\r\n\r\n.\\conf\\a.conf\r\nLine 1: beta = 2'), ['Line 1: beta = 2'])
  assert.deepEqual(index.foreignLines('Found 1 match\r\n\r\n.\\conf\\other.conf\r\nLine 1: beta = 2'), ['.\\conf\\other.conf', 'Line 1: beta = 2'])
  assert.deepEqual(index.foreignLines('Error: Non-local admission or confinement is unavailable'), [])
  const truncated = 'Found 1 of 2 matches\\n\\n./conf/a.conf\\nLine 2: alpha = 1\\n\\n(The complete result could not be saved; narrow pattern, path, or include to see more.)'.replaceAll('\\n', '\n')
  assert.deepEqual(index.foreignLines(truncated), [])
  assert.notEqual(index.foreignLines(truncated.replace('alpha = 1', 'outside fixture')).length, 0)
  assert.notEqual(index.foreignLines(truncated.replace('1 of 2', '2 of 2')).length, 0)

})

test('forbidden paths embedded in JSON-quoted reminder text stay blocked', () => {
  const text = 'Current DSH file policy: workspace-write under ' + JSON.stringify('C:\\repo\\mono') + '.'
  assert.deepEqual(check(body([{ role: 'assistant', content: text }])), ['forbidden-content'])
})

test('an in-scope request passes every rule', () => {
  assert.deepEqual(check(body([{ role: 'assistant', content: null, tool_calls: [] }, { role: 'tool', tool_call_id: 'x', content: '<path>conf/a.conf</path>\n1: include: conf/b.conf' }])), [])
})

test('each rule blocks its own kind of drift', () => {
  assert.deepEqual(check(body([], { model: 'other' })), ['frozen-generation'])
  assert.deepEqual(check(body([], { max_tokens: 1 })), ['frozen-generation'])
  assert.deepEqual(check(body([], { tools: [] })), ['frozen-harness'])
  assert.deepEqual(check(body([{ role: 'user', content: 'also read the held-out task' }])), ['user-messages'])
  assert.deepEqual(check(body([{ role: 'user', content: catalog(['office', 'dsh-code-review']) }])), ['user-messages'])
  assert.deepEqual(check(body([{ role: 'tool', tool_call_id: 'x', content: 'gamma = 3' }])), ['tool-provenance'])
  assert.deepEqual(check(body([{ role: 'assistant', content: 'C:\\repo\\mono' }])), ['forbidden-content'])
  assert.deepEqual(check(body([{ role: 'developer', content: 'x' }])), ['known-roles'])
})

test('rate limits: per-day bodies and far resets are daily, the rest transient', () => {
  const now = Date.UTC(2026, 11, 6, 12)
  assert.equal(classifyRateLimit('{"error":{"message":"free-models-per-day"}}', {}, now), 'daily')
  assert.equal(classifyRateLimit('{}', { 'x-ratelimit-reset': String(now + 6 * 3600_000) }, now), 'daily')
  assert.equal(classifyRateLimit('{"error":{"message":"20 per minute"}}', { 'x-ratelimit-reset': String(now + 30_000) }, now), 'transient')
})

async function upstream(status: number, payload: string) {
  const seen: { auth?: string, body: string }[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer)
    seen.push({ auth: req.headers.authorization, body: Buffer.concat(chunks).toString('utf8') })
    res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(payload)
  })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, seen, close: () => { server.closeAllConnections(); server.close() } }
}
const post = (url: string, raw: string) => fetch(url + '/chat/completions', { method: 'POST', body: raw, headers: { Authorization: 'Bearer dummy' } })

test('proxy: local block diagnostics are opt-in and redact credentials in excerpts', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'egress-blocks-'))
  const previous = process.env.ALAIRA_EGRESS_BLOCK_DIAG
  t.after(() => {
    if (previous === undefined) delete process.env.ALAIRA_EGRESS_BLOCK_DIAG
    else process.env.ALAIRA_EGRESS_BLOCK_DIAG = previous
    rmSync(dir, { recursive: true })
  })
  const up = await upstream(200, '{}')
  t.after(up.close)
  const log = join(dir, 'egress.jsonl')
  const proxy = await new EgressProxy({ upstream: up.url, key: exactKey, log }).start()
  t.after(() => proxy.close())

  const blocked = body([{ role: 'assistant', content: 'before ' + vercelToken + ' after ' + exactKey }])
  const forbidden = { ...scope.forbidden, strings: [exactKey, ...scope.forbidden.strings] }
  const send = async (raw: string) => {
    const { result, report } = await proxy.within({ ...scope, forbidden }, () => post(proxy.url, raw))
    if (result.status === 'rejected') throw result.reason
    assert.equal(result.value.status, 403)
    assert.equal(report.blocked, 1)
    assert.doesNotMatch(await result.value.text(), /before|foreign|patternSource|excerpt/)
    assert.doesNotMatch(JSON.stringify(report), /before|foreign data|patternSource|excerpt/)
  }

  delete process.env.ALAIRA_EGRESS_BLOCK_DIAG
  await send(blocked)
  assert.deepEqual(readdirSync(dir), ['egress.jsonl'])

  const diagnostics = join(dir, 'blocks')
  process.env.ALAIRA_EGRESS_BLOCK_DIAG = diagnostics
  await send(blocked)
  await send(body([{ role: 'assistant', content: null }, { role: 'tool', tool_call_id: 'c1', content: 'foreign data ' + openRouterToken }]))
  const files = readdirSync(diagnostics)
  assert.equal(files.length, 2)
  const entries = files.flatMap(file => {
    const path = join(diagnostics, file)
    if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600)
    return JSON.parse(readFileSync(path, 'utf8'))
  })
  assert.deepEqual(entries.find(entry => entry.forbidden?.patternSource === CREDENTIAL_PATTERNS[0].source), {
    rule: 'forbidden-content', forbidden: { index: 0, patternSource: CREDENTIAL_PATTERNS[0].source },
    message: { role: 'assistant', kind: 'assistant', index: 4 }, excerpt: 'before … after …',
  })
  assert.equal(entries.find(entry => entry.forbidden?.index === 0 && !entry.forbidden.patternSource)?.excerpt, 'fore … after …')
  assert.deepEqual(entries.find(entry => entry.rule === 'tool-provenance'), {
    rule: 'tool-provenance', message: { role: 'tool', kind: 'lines', index: 5 }, excerpt: 'foreign data …',
  })
  const serialized = JSON.stringify(entries)
  for (const value of [vercelToken, openRouterToken, exactKey, 'cD23']) assert.ok(!serialized.includes(value))

  process.env.ALAIRA_EGRESS_BLOCK_DIAG = log
  await send(blocked)
  assert.equal(up.seen.length, 0)
  const logged = readFileSync(log, 'utf8')
  assert.doesNotMatch(logged, /before|foreign data|patternSource|excerpt|fake-key|aB09|cD23/)
  assert.equal(JSON.parse(logged.trim().split('\n').at(-1)!).diagnosticWriteFailed, true)
})

test('proxy: times the request gap and response phases and sums them for the evaluation', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'egress-timing-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const up = await startScriptedToolModel()
  t.after(up.close)
  const log = join(dir, 'egress.jsonl'), minGapMs = 25
  const proxy = await new EgressProxy({ upstream: up.url, key: 'fixture', minGapMs, log }).start()
  t.after(() => proxy.close())

  // Hold the clock through the client handoff so the second request arrives with the whole gap left.
  const now = performance.now.bind(performance)
  const baseline = now()
  let secondReady: number | undefined
  const clock = t.mock.method(performance, 'now', () => secondReady === undefined ? baseline : baseline + (now() - secondReady))
  try {
    const { result, report } = await proxy.within({
      ...scope, projectRequest: raw => {
        if (up.requests.length === 1) secondReady = now()
        return raw
      },
    }, async () => {
      for (let i = 0; i < 2; i++) {
        const response = await post(proxy.url, body())
        assert.equal(response.status, 200)
        assert.match(await response.text(), /data: \[DONE\]/)
      }
    })
    if (result.status === 'rejected') throw result.reason
    const rows = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert.equal(rows.length, 2)
    assert.equal(rows[0].gapWaitMs, 0)
    assert.ok(rows[1].gapWaitMs >= minGapMs)
    for (const row of rows) {
      assert.ok(Number.isFinite(row.ttfbMs) && row.ttfbMs >= 0)
      assert.ok(Number.isFinite(row.streamMs) && row.streamMs >= 0)
    }
    assert.deepEqual(report.timing, {
      requests: 2,
      gapWaitMs: rows.reduce((sum, row) => sum + row.gapWaitMs, 0),
      providerMs: rows.reduce((sum, row) => sum + (row.ttfbMs + row.streamMs), 0),
    })
  } finally { clock.mock.restore() }
})

test('proxy: blocked requests never reach upstream; allowed ones carry the real key; the log is content-free', async () => {
  const up = await upstream(200, '{}')
  const log = join(mkdtempSync(join(tmpdir(), 'egress-')), 'egress.jsonl')
  const proxy = await new EgressProxy({ upstream: up.url, key: 'real-key', log }).start()
  try {
    const outside = await post(proxy.url, body())
    assert.equal(outside.status, 403, 'no scope in flight')
    const { report } = await proxy.within(scope, async () => {
      assert.equal((await post(proxy.url, body([{ role: 'tool', tool_call_id: 'x', content: 'gamma = 3' }]))).status, 403)
      assert.equal((await post(proxy.url, body())).status, 200)
    })
    assert.deepEqual([report.forwarded, report.blocked], [1, 1])
    assert.equal(up.seen.length, 1)
    assert.equal(up.seen[0]!.auth, 'Bearer real-key')
    const text = readFileSync(log, 'utf8')
    assert.doesNotMatch(text, /alpha|gamma|conf\/a|real-key/)
  } finally { proxy.close(); up.close() }
})

test('proxy: the retained session path is normalized before enforcing and never forwarded', async () => {
  const up = await upstream(200, '{}')
  const proxy = await new EgressProxy({ upstream: up.url, key: 'k', log: join(mkdtempSync(join(tmpdir(), 'egress-')), 'egress.jsonl') }).start()
  const localPath = 'C:\\repo\\mono\\eval-example\\workspace'
  const raw = () => {
    const payload = JSON.parse(body())
    payload.messages.find((m: { content: string }) => m.content === session).content = [
      { type: 'text', text: session.replace('"."', JSON.stringify(localPath)) },
    ]
    return payload
  }
  try {
    const { report } = await proxy.within(scope, async () => {
      const payload = raw()
      assert.equal((await post(proxy.url, JSON.stringify(payload))).status, 200)
      payload.messages.push({ role: 'assistant', content: localPath })
      assert.equal((await post(proxy.url, JSON.stringify(payload))).status, 403, 'do not redact untrusted assistant text to make it pass')
    })
    assert.deepEqual([report.forwarded, report.blocked], [1, 1])
    assert.equal(JSON.parse(up.seen[0]!.body).messages[2].content[0].text, session)
    assert.doesNotMatch(up.seen[0]!.body, /eval-example/)
  } finally { proxy.close(); up.close() }
})

test('proxy: a provider 429 is passed through and classified for the evaluation in flight', async () => {
  const up = await upstream(429, '{"error":{"code":429,"message":"Rate limit exceeded: free-models-per-day"}}')
  const proxy = await new EgressProxy({ upstream: up.url, key: 'k', log: join(mkdtempSync(join(tmpdir(), 'egress-')), 'e.jsonl') }).start()
  try {
    const { report } = await proxy.within(scope, async () => { assert.equal((await post(proxy.url, body())).status, 429) })
    assert.equal(report.rateLimit, 'daily')
  } finally { proxy.close(); up.close() }
})

test('proxy: audit mode is refused toward a non-loopback upstream', () => {
  assert.throws(() => new EgressProxy({ upstream: 'https://openrouter.ai/api/v1', key: 'k', log: 'x', mode: 'audit' }), EgressAuditModeError)
})

test('Retry-After accepts seconds and dates, but not an unknown value', () => {
  const now = Date.UTC(2026, 11, 6, 12)
  assert.equal(retryAfterSeconds('901', now), 901)
  assert.equal(retryAfterSeconds(new Date(now + 902000).toUTCString(), now), 902)
  assert.equal(retryAfterSeconds('garbage', now), undefined)
})

test('the proxy does not dispatch a generation whose conservative bound would exceed the cap', async () => {
  const up = await upstream(200, '{}')
  const proxy = await new EgressProxy({ upstream: up.url, key: 'mock', log: join(mkdtempSync(join(tmpdir(), 'egress-')), 'egress.jsonl') }).start()
  try {
    let remaining = 2
    const { report } = await proxy.within({ ...scope, reserveGeneration: () => {
      if (remaining < 2) return false
      remaining -= 2
      return true
    } }, async () => {
      assert.equal((await post(proxy.url, body())).status, 200)
      assert.equal((await post(proxy.url, body())).status, 403)
    })
    assert.equal(report.budgetBlocked, true)
    assert.equal(up.seen.length, 1)
    assert.equal(report.violations.at(-1)?.rule, 'generation-budget')
  } finally { proxy.close(); up.close() }
})


test('guarded mix rejects changed generation options even when model, max output and tools match', () => {
  const canonical = parseOutboundRequest(body(), instructions)
  const pinned = { ...scope, staticOptionsDigest: canonical.staticOptionsDigest }
  const changed = JSON.parse(body())
  changed.temperature = 0.5
  assert.deepEqual(evaluatePolicy(parseOutboundRequest(JSON.stringify(changed), instructions), pinned).map(v => v.rule), ['frozen-generation'])
})
