import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EgressProxy } from './proxy.ts'
import { EgressBlockedError, GuardedTaskEvaluator } from './guarded-evaluator.ts'
import { DUMMY_KEY, loopbackRoutePatch } from '../round/environment.ts'

const instructions = 'Sum the amounts in data/a.txt and answer as JSON.'
const definition = { manifest: { id: 't1', modality: 'text', input: { instructions, fixtures: { 'data/a.txt': 'alpha 3\nbeta 4\n' } } } }
const body = (extra: object[] = []) => JSON.stringify({ model: 'm', max_tokens: 4096, tools: [{ type: 'function', function: { name: 'read' } }],
  messages: [{ role: 'system', content: 'You are a coding agent.' }, { role: 'user', content: instructions }, ...extra] })

async function upstream() {
  const received: string[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer)
    received.push(Buffer.concat(chunks).toString('utf8'))
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{}')
  })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  return { url: `http://127.0.0.1:${(server.address() as any).port}/v1`, received, close: () => { server.closeAllConnections(); server.close() } }
}

/** A stand-in for the audited DSH evaluator: it sends the given bodies to the endpoint it was bound to. */
const fakeEvaluator = (endpoint: () => string, bodies: () => string[]) => ({
  fingerprint: () => 'fake',
  evaluate: async () => {
    for (const raw of bodies()) {
      const res = await fetch(endpoint() + '/chat/completions', { method: 'POST', body: raw })
      if (!res.ok) throw new Error('provider error ' + res.status)
    }
    return { status: 'pass' }
  },
})

async function rig(liveBodies: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'guarded-'))
  const standIn = await upstream(), provider = await upstream()
  const captureProxy = await new EgressProxy({ upstream: standIn.url, key: 'loopback', log: join(dir, 'capture.jsonl'), mode: 'audit' }).start()
  const liveProxy = await new EgressProxy({ upstream: provider.url, key: 'real-key', log: join(dir, 'live.jsonl') }).start()
  const evaluator = new GuardedTaskEvaluator({
    capture: fakeEvaluator(() => captureProxy.url, () => [body()]), live: fakeEvaluator(() => liveProxy.url, () => liveBodies),
    captureProxy, liveProxy, model: 'm', maxTokens: 4096, upstreamHost: 'provider.test', forbidden: { strings: ['real-key'], patterns: [] },
  })
  return { evaluator, provider, standIn, close: () => { captureProxy.close(); liveProxy.close(); standIn.close(); provider.close() } }
}

test('a valid evaluation reaches the provider only through the gateway, after a loopback capture', async () => {
  const r = await rig([body(), body([{ role: 'assistant', content: 'checking' }])])
  try {
    assert.deepEqual(await r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), { status: 'pass' })
    assert.equal(r.standIn.received.length, 1, 'one capture request to the loopback stand-in')
    assert.equal(r.provider.received.length, 2, 'both live requests forwarded')
  } finally { r.close() }
})

test('an out-of-scope request never reaches the provider and fails as an egress error, not a task result', async () => {
  const r = await rig([body([{ role: 'user', content: 'unrelated data from elsewhere' }])])
  try {
    await assert.rejects(r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), (e: unknown) => e instanceof EgressBlockedError && e.rules.includes('user-messages'))
    assert.equal(r.provider.received.length, 0)
  } finally { r.close() }
})

test('there is no direct route: DSH routes are loopback-only and carry the dummy key', () => {
  assert.throws(() => loopbackRoutePatch('https://ai-gateway.vercel.sh/v1', 'm'), /loopback/)
  assert.throws(() => loopbackRoutePatch('http://10.0.0.5:8080/v1', 'm'), /loopback/)
  const patch = loopbackRoutePatch('http://127.0.0.1:4000/v1', 'm')
  assert.match(patch, /baseURL: "http:\/\/127\.0\.0\.1:4000\/v1"/)
  assert.match(patch, /apiKeyEnv: OPENROUTER_API_KEY/)
  assert.equal(DUMMY_KEY, 'egress-local')
})

test('the guarded identity differs from the live evaluator alone', async () => {
  const r = await rig([])
  try { assert.notEqual(r.evaluator.fingerprint(), 'fake') } finally { r.close() }
})
