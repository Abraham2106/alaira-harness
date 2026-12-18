import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { deriveProposerSeed } from '../../../alaira-core/src/proposer/contracts.ts'
import { DraftOutputSchema } from '../../../alaira-core/src/proposer/draft.ts'
import { requestDraft } from '../../../alaira-core/src/hosts/openrouter-proposer/client.ts'
import { startScriptedToolModel } from '../testing/scripted-model.mjs'
import { startProposerGateway } from './proposer-gateway.ts'

const model = 'vendor/proposer:free'
const maxTokens = 128
const key = 'fixture-upstream-key'
const dummy = 'egress-local'
const prompt = 'A private fixture prompt with "quoted": text'
const marker = 'do-not-send'
const localPath = 'C:\\private\\home'
const payload = {
  model, messages: [{ role: 'user', content: prompt }], temperature: 0, max_tokens: maxTokens, stream: false,
}
const draft = {
  model,
  choices: [{ message: { content: '{"patches":[]}' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 3, completion_tokens: 2 },
}

async function gateway(t: TestContext, upstream: string,
  sampling: Pick<Parameters<typeof startProposerGateway>[0], 'temperature' | 'schedule'> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'proposer-gateway-'))
  const log = join(dir, 'requests.jsonl')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const gateway = await startProposerGateway({ ...sampling, upstream, key, model, maxTokens, forbidden: [marker, localPath], log })
  const readLog = () => readFileSync(log, 'utf8')
  t.after(() => gateway.close())
  return { ...gateway, readLog, rows: () => readLog().trim().split('\n').map(line => JSON.parse(line)) }
}

async function fakeUpstream(t: TestContext, status = 200, reply = JSON.stringify(draft)) {
  const seen: { url: string | undefined, authorization: string | undefined, body: string }[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    seen.push({ url: req.url, authorization: req.headers.authorization, body: Buffer.concat(chunks).toString() })
    res.writeHead(status, { 'Content-Type': 'application/json', 'Retry-After': '5' }).end(reply)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>(resolve => {
    server.close(() => resolve())
    server.closeAllConnections()
  }))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return { seen, url: 'http://127.0.0.1:' + address.port + '/v1' }
}

const draftRequest = () => ({ model, prompt, maxTokens, apiKey: dummy, signal: AbortSignal.timeout(5000) })

function post(endpoint: string, body: string) {
  return fetch(endpoint + '/chat/completions', {
    method: 'POST', body, headers: { Authorization: 'Bearer ' + dummy, 'Content-Type': 'application/json' },
  })
}

test('relays a draft to the pinned upstream with its key and logs only metadata', async t => {
  const upstream = await fakeUpstream(t)
  const proxy = await gateway(t, upstream.url)
  const result = await requestDraft({ ...draftRequest(), endpoint: proxy.url })

  assert.deepEqual(result, { text: '{"patches":[]}', reportedModel: model, inputTokens: 3, outputTokens: 2, rateLimitedAttempts: 0 })
  const raw = JSON.stringify(payload)
  assert.deepEqual(upstream.seen, [{ url: '/v1/chat/completions', authorization: 'Bearer ' + key, body: raw }])
  const [{ at, ...row }] = proxy.rows()
  assert.ok(Number.isFinite(Date.parse(at)))
  assert.deepEqual(row, { decision: 'allowed', reason: 'forwarded', status: 200, bytes: Buffer.byteLength(raw) })
  for (const value of [prompt, 'A private fixture prompt', key, dummy, model]) assert.ok(!proxy.readLog().includes(value))
})

test('blocks invalid routes, shapes and forbidden content before dispatch', async t => {
  const upstream = await fakeUpstream(t)
  const proxy = await gateway(t, upstream.url)
  const raw = JSON.stringify(payload)
  const badBodies = [
    JSON.stringify({ ...payload, model: 'another/model' }),
    JSON.stringify({ ...payload, messages: [...payload.messages, ...payload.messages] }),
    JSON.stringify({ ...payload, messages: [{ ...payload.messages[0], name: 'extra' }] }),
    JSON.stringify({ ...payload, messages: [{ role: 'system', content: prompt }] }),
    JSON.stringify({ ...payload, tools: [] }),
    JSON.stringify({ ...payload, max_tokens: maxTokens + 1 }),
    JSON.stringify({ ...payload, max_tokens: 0 }),
    JSON.stringify({ ...payload, temperature: 1 }),
    JSON.stringify({ ...payload, seed: 1 }),
    JSON.stringify({ ...payload, stream: true }),
    '{"model":"another/model",' + raw.slice(1),
    JSON.stringify({ ...payload, messages: [{ role: 'user', content: marker }] }),
    raw.replace(JSON.stringify(prompt), '"\\u0064o-not-send"'),
    JSON.stringify({ ...payload, messages: [{ role: 'user', content: JSON.stringify({ path: localPath }) }] }),
    '{',
    'x'.repeat(4 * 1024 * 1024 + 1),
  ]
  for (const body of badBodies) assert.equal((await post(proxy.url, body)).status, 403)
  assert.equal((await fetch(proxy.url + '/chat/completions')).status, 403)
  assert.equal((await post(proxy.url + '/other', raw)).status, 403)
  assert.deepEqual(upstream.seen, [])
  const rows = proxy.rows()
  assert.equal(rows.length, badBodies.length + 2)
  assert.ok(rows.every(row => row.decision === 'blocked' && row.status === 403))
  assert.equal(rows.filter(row => row.reason === 'forbidden-content').length, 3)
  for (const value of [marker, 'private', key, dummy]) assert.ok(!proxy.readLog().includes(value))
})

test('preserves a bounded upstream error and rejects an oversized response', async t => {
  const reply = '{ "error": { "code": 429 } }\n'
  const limited = await fakeUpstream(t, 429, reply)
  const oversized = await fakeUpstream(t, 200, 'x'.repeat(256 * 1024 + 1))
  const proxy = await gateway(t, limited.url)
  const boundedProxy = await gateway(t, oversized.url)

  const result = await post(proxy.url, JSON.stringify(payload))
  assert.equal(result.status, 429)
  assert.equal(result.headers.get('content-type'), 'application/json')
  assert.equal(result.headers.get('retry-after'), '5')
  assert.equal(await result.text(), reply)
  assert.equal(proxy.rows()[0].status, 429)

  const large = await post(boundedProxy.url, JSON.stringify(payload))
  assert.equal(large.status, 502)
  assert.equal(await large.text(), '')
  assert.equal(boundedProxy.rows()[0].reason, 'upstream-failed')
})

test('the rehearsal stand-in returns a non-streaming draft through the gateway', async t => {
  const standIn = await startScriptedToolModel({ allowDrafts: true })
  t.after(() => standIn.close())
  const proxy = await gateway(t, standIn.url)

  const result = await requestDraft({ ...draftRequest(), endpoint: proxy.url })
  assert.deepEqual(result, { text: '{"patches":[]}', reportedModel: model, inputTokens: 1, outputTokens: 1, rateLimitedAttempts: 0 })
})

test('the rehearsal stand-in can propose a single audited prompt patch through the gateway', async t => {
  const standIn = await startScriptedToolModel({ allowDrafts: true, rehearsalPatch: true })
  t.after(() => standIn.close())
  const proxy = await gateway(t, standIn.url)
  const result = await requestDraft({ ...draftRequest(), endpoint: proxy.url })
  const { patches } = DraftOutputSchema.parse(JSON.parse(result.text))
  assert.equal(patches.length, 1)
  assert.equal(patches[0]!.relativePath, 'userland/prompts/base.txt')
  assert.equal(patches[0]!.content, 'Check the requested output format before answering.')
  assert.equal(patches[0]!.audit.surface, 'prompt')
  for (const score of [1, 0]) {
    const history = [{ content: patches[0]!.content, score }]
    const next = await requestDraft({ ...draftRequest(), endpoint: proxy.url, prompt: JSON.stringify({ history }) })
    const edit = DraftOutputSchema.parse(JSON.parse(next.text)).patches[0]!
    assert.equal(edit.content, score === 0 ? 'Verify the evidence before formatting the answer.' : patches[0]!.content)
  }
})

test('allows only configured temperature and scheduled campaign seeds', async t => {
  const upstream = await fakeUpstream(t)
  const schedule = { seed: 'trial', maxRounds: 2, candidateCount: 3 }
  const temperature = 0.7
  await assert.rejects(gateway(t, upstream.url, { schedule }), /positive temperature/)
  await assert.rejects(gateway(t, upstream.url, { temperature: 3 }), /temperature/)
  await assert.rejects(gateway(t, upstream.url, { temperature, schedule: { ...schedule, maxRounds: 100000 } }), /slots/)
  const proxy = await gateway(t, upstream.url, { temperature, schedule })
  const seed = deriveProposerSeed(schedule.seed, 2, 3)
  const body = { ...payload, temperature, seed }
  for (const invalid of [
    JSON.stringify({ ...payload, temperature }),
    JSON.stringify({ ...body, temperature: 0 }),
    JSON.stringify({ ...body, seed: String(seed) }),
    JSON.stringify({ ...body, seed: deriveProposerSeed(schedule.seed, 3, 1) }),
    JSON.stringify({ ...body, seed: deriveProposerSeed(schedule.seed, 1, 4) }),
    JSON.stringify({ ...body, extra: true }),
    '{"seed":0,' + JSON.stringify(body).slice(1),
  ]) assert.equal((await post(proxy.url, invalid)).status, 403)
  assert.equal(upstream.seen.length, 0)
  await requestDraft({ ...draftRequest(), endpoint: proxy.url, temperature, seed })
  assert.deepEqual(JSON.parse(upstream.seen[0]!.body), body)
  const unseeded = await gateway(t, upstream.url, { temperature })
  assert.equal((await post(unseeded.url, JSON.stringify(body))).status, 403)
  await requestDraft({ ...draftRequest(), endpoint: unseeded.url, temperature })
  assert.deepEqual(JSON.parse(upstream.seen[1]!.body), { ...payload, temperature })
})

test('a proposer 429 retried by the client is forwarded and logged once per attempt (MOCK)', async t => {
  const seen: string[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    seen.push(Buffer.concat(chunks).toString())
    if (seen.length === 1) res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '5' }).end('{"error":{"code":429}}')
    else res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(draft))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections() }))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const proxy = await gateway(t, 'http://127.0.0.1:' + address.port + '/v1')
  const waits: number[] = []
  const result = await requestDraft({ ...draftRequest(), endpoint: proxy.url, sleep: async ms => { waits.push(ms) } })
  assert.equal(result.rateLimitedAttempts, 1)
  assert.deepEqual(waits, [5_000])
  assert.equal(seen.length, 2)
  assert.equal(seen[0], seen[1])
  assert.deepEqual(proxy.rows().map(row => [row.decision, row.status]), [['allowed', 429], ['allowed', 200]])
})
