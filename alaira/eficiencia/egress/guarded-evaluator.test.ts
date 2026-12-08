import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TurnClosureEvidence } from '../../../alaira-core/src/tasks/ports.ts'
import { EgressProxy } from './proxy.ts'
import { EgressBlockedError, EgressRateLimitedError, GuardedTaskEvaluator, type AuditedEvaluator } from './guarded-evaluator.ts'
import { DUMMY_KEY, loopbackRoutePatch } from '../round/environment.ts'
import { startScriptedToolModel } from '../testing/scripted-model.mjs'

const instructions = 'Sum the amounts in data/a.txt and answer as JSON.'
const definition = { manifest: { id: 't1', modality: 'text', input: { instructions, fixtures: { 'data/a.txt': 'alpha 3\nbeta 4\n' } } } }
const body = (extra: object[] = []) => JSON.stringify({ model: 'm', max_tokens: 4096, tools: [{ type: 'function', function: { name: 'read' } }],
  messages: [{ role: 'system', content: 'You are a coding agent.' }, { role: 'user', content: instructions }, ...extra] })

async function upstream(firstResponse?: { status: number; retryAfter?: number }) {
  const requests: string[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer)
    requests.push(Buffer.concat(chunks).toString('utf8'))
    if (requests.length === 1 && firstResponse) {
      const { status, retryAfter } = firstResponse
      if (retryAfter !== undefined) res.setHeader('Retry-After', retryAfter)
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end('{"error":{"message":"Provider temporarily unavailable"}}')
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{}')
  })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  return { url: `http://127.0.0.1:${(server.address() as any).port}/v1`, requests, close: () => { server.closeAllConnections(); server.close() } }
}

/** A stand-in for the audited DSH evaluator: it sends the given bodies to the endpoint it was bound to. */
const fakeEvaluator = (endpoint: () => string, bodies: () => string[], result = { status: 'pass' }): AuditedEvaluator => ({
  fingerprint: () => 'fake',
  evaluate: async () => {
    for (const raw of bodies()) {
      const res = await fetch(endpoint() + '/chat/completions', { method: 'POST', body: raw })
      await res.text()
      if (!res.ok) throw new Error('provider error ' + res.status)
    }
    return result
  },
})

async function rig(liveBodies: string[], options: {
  provider?: Awaited<ReturnType<typeof upstream>>
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  closure?: TurnClosureEvidence
  onClosure?: (task: string, closure: TurnClosureEvidence) => void
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'guarded-'))
  const standIn = await upstream(), provider = options.provider ?? await upstream()
  const captureProxy = await new EgressProxy({ upstream: standIn.url, key: 'loopback', log: join(dir, 'capture.jsonl'), mode: 'audit' }).start()
  const liveProxy = await new EgressProxy({ upstream: provider.url, key: 'real-key', log: join(dir, 'live.jsonl') }).start()
  let liveRuns = 0
  const liveResult = { status: 'pass', ...(options.closure && { closure: options.closure }) }
  const waits: number[] = []
  const evaluator = new GuardedTaskEvaluator({
    capture: fakeEvaluator(() => captureProxy.url, () => [body()]),
    live: fakeEvaluator(() => liveProxy.url, () => { liveRuns++; return liveBodies }, liveResult),
    captureProxy, liveProxy, model: 'm', maxTokens: 4096, upstreamHost: 'provider.test', forbidden: { strings: ['real-key'], patterns: [] },
    ...(options.onClosure && { onClosure: options.onClosure }),
    sleep: async (ms, signal) => { waits.push(ms); await options.sleep?.(ms, signal) },
  })
  return { evaluator, provider, standIn, liveResult, waits, get liveRuns() { return liveRuns },
    close: () => { captureProxy.close(); liveProxy.close(); standIn.close(); provider.close() } }
}

test('a valid evaluation reaches the provider only through the gateway, after a loopback capture', async () => {
  const r = await rig([body(), body([{ role: 'assistant', content: 'checking' }])])
  try {
    assert.deepEqual(await r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), { status: 'pass' })
    assert.equal(r.standIn.requests.length, 1, 'one capture request to the loopback stand-in')
    assert.equal(r.provider.requests.length, 2, 'both live requests forwarded')
  } finally { r.close() }
})

test('passes through the live closure and reports it once to the diagnostics callback', async t => {
  const closure: TurnClosureEvidence = {
    lastGeneration: { finishReason: 'stop', requestedTools: false, requestedToolCount: 0 },
    turnEnd: { reason: 'completed', status: null },
    artifactMessageIndex: 0, laterAssistantMessageOrGeneration: false,
  }
  const rows: unknown[] = []
  const r = await rig([body([{ role: 'assistant', content: 'private model text' }])], {
    closure, onClosure: (task, evidence) => rows.push({ task, closure: evidence }),
  })
  t.after(r.close)
  const result = await r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {})
  assert.strictEqual(result, r.liveResult)
  assert.strictEqual(result.closure, closure)
  assert.deepEqual(rows, [{ task: 't1', closure }])
})

test('an out-of-scope request never reaches the provider and fails as an egress error, not a task result', async () => {
  const r = await rig([body([{ role: 'user', content: 'unrelated data from elsewhere' }])])
  try {
    await assert.rejects(r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), (e: unknown) => e instanceof EgressBlockedError && e.rules.includes('user-messages'))
    assert.equal(r.provider.requests.length, 0)
    assert.equal(r.liveRuns, 1)
    assert.deepEqual(r.waits, [])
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

test('a transient 429 retries the live evaluation with the same capture and returns the successful result', async t => {
  const r = await rig([body()], { provider: await upstream({ status: 429, retryAfter: 301 }) })
  t.after(r.close)
  assert.strictEqual(await r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), r.liveResult)
  assert.equal(r.liveRuns, 2)
  assert.equal(r.standIn.requests.length, 1)
  assert.deepEqual(r.provider.requests, [body(), body()])
  assert.deepEqual(r.waits, [300_000])
})

test('a persistent transient 429 throws after three retries with the default delay', async t => {
  const r = await rig([body()], { provider: await startScriptedToolModel({ limit: 0, transient: true }) })
  t.after(r.close)
  await assert.rejects(r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), error => {
    assert.ok(error instanceof EgressRateLimitedError)
    assert.equal(error.kind, 'transient')
    assert.equal(error.retryAfterSeconds, undefined)
    assert.match(error.message, /after 3 retries/)
    return true
  })
  assert.equal(r.liveRuns, 4)
  assert.equal(r.standIn.requests.length, 1)
  assert.equal(r.provider.requests.length, 4)
  assert.deepEqual(r.waits, [60_000, 60_000, 60_000])
})

test('a daily 429 throws without waiting or retrying', async t => {
  const r = await rig([body()], { provider: await startScriptedToolModel({ limit: 0 }) })
  t.after(r.close)
  await assert.rejects(r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), error => {
    assert.ok(error instanceof EgressRateLimitedError)
    assert.equal(error.kind, 'daily')
    assert.match(error.message, /daily quota/)
    return true
  })
  assert.equal(r.liveRuns, 1)
  assert.equal(r.provider.requests.length, 1)
  assert.deepEqual(r.waits, [])
})

test('aborting the evaluation during the retry wait prevents another live run', async t => {
  const controller = new AbortController()
  const reason = new Error('evaluation cancelled')
  const r = await rig([body()], {
    provider: await upstream({ status: 429, retryAfter: 12 }),
    sleep: async (ms, signal) => {
      assert.equal(ms, 12_000)
      assert.strictEqual(signal, controller.signal)
      controller.abort(reason)
    },
  })
  t.after(r.close)
  await assert.rejects(r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, controller), error => error === reason)
  assert.equal(r.liveRuns, 1)
})

test('a provider error other than a 429 is surfaced without retrying', async t => {
  const r = await rig([body()], { provider: await upstream({ status: 502 }) })
  t.after(r.close)
  await assert.rejects(r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), /provider error 502/)
  assert.equal(r.liveRuns, 1)
  assert.equal(r.provider.requests.length, 1)
  assert.deepEqual(r.waits, [])
})
