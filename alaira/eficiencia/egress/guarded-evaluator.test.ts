import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DshSdkEvaluationError } from '../../../alaira-core/src/hosts/dsh-sdk/evaluator.ts'
import type { TaskEvaluationResultPort, TurnClosureEvidence } from '../../../alaira-core/src/tasks/ports.ts'
import { EgressProxy, type RateLimitRetryOptions } from './proxy.ts'
import { minimalPersonaRequest, EgressBlockedError, EgressRateLimitedError, GuardedTaskEvaluator, type AuditedEvaluator, type ClosureRow } from './guarded-evaluator.ts'
import { DEFAULT_CONTEXT_WINDOW, DUMMY_KEY, loopbackRoutePatch } from '../round/environment.ts'
import { startScriptedToolModel } from '../testing/scripted-model.mjs'

const instructions = 'Sum the amounts in data/a.txt and answer as JSON.'
const definition = { manifest: { id: 't1', version: 'v1', modality: 'text', input: { instructions, fixtures: { 'data/a.txt': 'alpha 3\nbeta 4\n' } } } }
const cost = { unit: 'tokens', total: 10, modelCalls: 1, complete: true } as const
const pass: TaskEvaluationResultPort = {
  cost,
  verification: { taskId: 't1', taskVersion: 'v1', manifestHash: 'manifest', inputHash: 'input', artifactHash: 'artifact',
    evidenceKind: 'synthetic', baseline: false, status: 'pass', detail: null, checks: [], metric: null, metricValue: 1 },
}
const closure: TurnClosureEvidence = {
  lastGeneration: { finishReason: 'stop', requestedTools: false, requestedToolCount: 0 },
  turnEnd: { reason: 'completed', status: null },
  artifactMessageIndex: 0, laterAssistantMessageOrGeneration: false,
}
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
const fakeEvaluator = (endpoint: () => string, bodies: () => string[], result = pass): AuditedEvaluator => ({
  fingerprint: () => 'fake',
  evaluate: async () => {
    for (const raw of bodies()) {
      const res = await fetch(endpoint() + '/chat/completions', { method: 'POST', body: raw })
      await res.text()
      if (!res.ok) {
        const cause = new Error('provider error ' + res.status)
        throw result.closure === undefined ? cause : new DshSdkEvaluationError(cause, result.cost, undefined, result.closure)
      }
    }
    return result
  },
})

async function rig(liveBodies: string[], options: {
  minimalPersona?: boolean
  captureBody?: string
  forbiddenStrings?: string[]
  provider?: Awaited<ReturnType<typeof upstream>>
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  closure?: TurnClosureEvidence
  onClosure?: (row: ClosureRow) => void
  requireClosureEvidence?: true
  proxyRetry?: RateLimitRetryOptions
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'guarded-'))
  const standIn = await upstream(), provider = options.provider ?? await upstream()
  const captureProxy = await new EgressProxy({ upstream: standIn.url, key: 'loopback', log: join(dir, 'capture.jsonl'), mode: 'audit' }).start()
  const proxyWaits: number[] = []
  const liveLog = join(dir, 'live.jsonl')
  const liveProxy = await new EgressProxy({ upstream: provider.url, key: 'real-key', log: liveLog,
    rateLimitRetry: { ...options.proxyRetry, sleep: async ms => { proxyWaits.push(ms) } } }).start()
  let liveRuns = 0
  const liveResult = { ...pass, ...(options.closure && { closure: options.closure }) }
  const waits: number[] = []
  const evaluator = new GuardedTaskEvaluator({
    capture: fakeEvaluator(() => captureProxy.url, () => [options.captureBody ?? body()]),
    live: fakeEvaluator(() => liveProxy.url, () => { liveRuns++; return liveBodies }, liveResult),
    captureProxy, liveProxy, model: 'm', maxTokens: 4096, upstreamHost: 'provider.test', forbidden: { strings: options.forbiddenStrings ?? ['real-key'], patterns: [] },
    minimalPersona: options.minimalPersona === true,
    ...(options.onClosure && { onClosure: options.onClosure }),
    ...(options.requireClosureEvidence && { requireClosureEvidence: options.requireClosureEvidence }),
    sleep: async (ms, signal) => { waits.push(ms); await options.sleep?.(ms, signal) },
  })
  return { dir, evaluator, provider, standIn, liveResult, waits, proxyWaits, liveLog, get liveRuns() { return liveRuns },
    close: () => { captureProxy.close(); liveProxy.close(); standIn.close(); provider.close() } }
}

test('a valid evaluation reaches the provider only through the gateway, after a loopback capture', async () => {
  const r = await rig([body(), body([{ role: 'assistant', content: 'checking' }])])
  try {
    assert.strictEqual(await r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), r.liveResult)
    assert.equal(r.standIn.requests.length, 1, 'one capture request to the loopback stand-in')
    assert.equal(r.provider.requests.length, 2, 'both live requests forwarded')
  } finally { r.close() }
})

test('writes content-free linkage for base and candidate live closures', async t => {
  const r = await rig([body([{ role: 'assistant', content: 'private model text' }])], {
    closure, onClosure: row => appendFileSync(path, JSON.stringify(row) + '\n'),
  })
  t.after(r.close)
  const path = join(r.dir, 'closures.jsonl')
  const patches = ['private base patch', 'private candidate patch']
  for (const [index, canonicalProfilePatch] of patches.entries()) {
    const result = await r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}, {
      canonicalProfilePatch, diagnostics: { evaluationId: `ev-${index}`, partition: 'heldOut', repetition: 2 },
    })
    assert.strictEqual(result, r.liveResult)
    assert.strictEqual(result.closure, closure)
  }
  const rows = readFileSync(path, 'utf8').trimEnd().split('\n').map(line => JSON.parse(line) as ClosureRow)
  assert.deepEqual(rows.map(({ at, ...row }) => {
    assert.equal(new Date(at).toISOString(), at)
    return row
  }), patches.map((patch, index) => ({
    task: 't1', taskVersion: 'v1', evaluationId: `ev-${index}`, partition: 'heldOut', repetition: 2,
    profilePatchDigest: createHash('sha256').update(patch).digest('hex'), liveAttempt: 1, closure,
  })))
  assert.notEqual(rows[0]?.profilePatchDigest, rows[1]?.profilePatchDigest)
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
  // Omission keeps the historical window byte for byte, so routes of existing campaigns keep their identity.
  assert.equal(DEFAULT_CONTEXT_WINDOW, 1_048_576)
  assert.match(patch, /contextWindow: 1048576\n/)
  assert.equal(loopbackRoutePatch('http://127.0.0.1:4000/v1', 'm', DEFAULT_CONTEXT_WINDOW), patch)
  assert.match(loopbackRoutePatch('http://127.0.0.1:4000/v1', 'm', 256_000), /contextWindow: 256000\n/)
  for (const bad of [0, -1, 1.5]) assert.throws(() => loopbackRoutePatch('http://127.0.0.1:4000/v1', 'm', bad), /context window/)
})

test('the guarded identity differs from the live evaluator alone', async () => {
  const r = await rig([])
  try { assert.notEqual(r.evaluator.fingerprint(), 'fake') } finally { r.close() }
})

test('a transient 429 retries the live evaluation with the same capture and returns the successful result', async t => {
  const rows: ClosureRow[] = []
  const r = await rig([body()], { provider: await upstream({ status: 429, retryAfter: 301 }), closure, onClosure: row => rows.push(row) })
  t.after(r.close)
  assert.strictEqual(await r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), r.liveResult)
  assert.equal(r.liveRuns, 2)
  assert.equal(r.standIn.requests.length, 1)
  assert.deepEqual(r.provider.requests, [body(), body()])
  assert.deepEqual(r.waits, [300_000])
  assert.deepEqual(rows.map(row => row.liveAttempt), [1, 2])
  for (const row of rows) {
    assert.equal(row.evaluationId, null)
    assert.equal(row.partition, null)
    assert.equal(row.repetition, null)
  }
})

test('a transient 429 after a successful generation does not replay the task', async t => {
  const requests = [body(), body([{ role: 'assistant', content: 'checking' }])]
  const r = await rig(requests, { provider: await startScriptedToolModel({ limit: 1, transient: true }), closure })
  t.after(r.close)
  await assert.rejects(r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), error => {
    assert.ok(error instanceof EgressRateLimitedError)
    assert.equal(error.kind, 'transient')
    assert.match(error.message, /automatic replay stopped/)
    assert.deepEqual(error.cost, { ...cost, complete: false })
    return true
  })
  assert.equal(r.liveRuns, 1)
  assert.equal(r.standIn.requests.length, 1)
  // The gateway resent the second request twice in place; the first turn was never replayed.
  assert.deepEqual(r.provider.requests, [requests[0], requests[1], requests[1], requests[1]])
  assert.deepEqual(r.proxyWaits, [5_000, 10_000])
  assert.deepEqual(r.waits, [])
})

test('counts failed closure writes across live retries and still returns the successful result by default', async t => {
  const r = await rig([body()], {
    provider: await upstream({ status: 429 }), closure, onClosure: () => { throw new Error('writer failed') },
    proxyRetry: { maxRetries: 0 },
  })
  t.after(r.close)
  assert.deepEqual(await r.evaluator.evaluate(definition, {}, {}, {}), {
    ...r.liveResult, diagnostics: { closureWriteFailures: 2 },
  })
  assert.equal(r.liveRuns, 2)
})

test('strict closure evidence surfaces the write failure and retains the live cost', async t => {
  const cause = new Error('writer failed')
  const r = await rig([body()], { closure, onClosure: () => { throw cause }, requireClosureEvidence: true })
  t.after(r.close)
  await assert.rejects(r.evaluator.evaluate(definition, {}, {}, {}), error => {
    assert.ok(error instanceof DshSdkEvaluationError)
    assert.match(error.message, /could not record DSH turn closure/)
    assert.equal((error.cause as Error).cause, cause)
    assert.strictEqual(error.cost, cost)
    return true
  })
  assert.equal(r.liveRuns, 1)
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
  // Each live run: one request plus two gateway retries.
  assert.equal(r.provider.requests.length, 12)
  assert.deepEqual(r.proxyWaits, [5_000, 10_000, 5_000, 10_000, 5_000, 10_000, 5_000, 10_000])
  assert.deepEqual(r.waits, [60_000, 60_000, 60_000])
})

test('the gateway retries a transient 429 in place, honouring Retry-After, and logs every attempt', async t => {
  const rows: ClosureRow[] = []
  const r = await rig([body()], { provider: await upstream({ status: 429, retryAfter: 7 }), closure, onClosure: row => rows.push(row) })
  t.after(r.close)
  assert.strictEqual(await r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), r.liveResult)
  assert.equal(r.liveRuns, 1, 'DSH saw one request and one response')
  assert.deepEqual(r.provider.requests, [body(), body()])
  assert.deepEqual(r.proxyWaits, [7_000])
  assert.deepEqual(r.waits, [])
  assert.deepEqual(rows.map(row => row.liveAttempt), [1])
  const log = readFileSync(r.liveLog, 'utf8').trimEnd().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(log.map(row => [row.attempt, row.status, row.retryInMs, row.rateLimit]),
    [[1, 429, 7_000, 'transient'], [2, 200, undefined, undefined]])
  assert.equal(log[0].bodySha256, log[1].bodySha256, 'the same request was resent')
})

test('a Retry-After beyond the gateway cap is not retried in place', async t => {
  const r = await rig([body()], { provider: await upstream({ status: 429, retryAfter: 61 }) })
  t.after(r.close)
  assert.strictEqual(await r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), r.liveResult)
  assert.deepEqual(r.proxyWaits, [])
  assert.deepEqual(r.waits, [61_000], 'the first-request evaluation retry waits instead')
  assert.equal(r.liveRuns, 2)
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
  assert.deepEqual(r.proxyWaits, [])
})

test('aborting the evaluation during the retry wait prevents another live run', async t => {
  const controller = new AbortController()
  const reason = new Error('evaluation cancelled')
  const r = await rig([body()], {
    provider: await upstream({ status: 429, retryAfter: 12 }),
    proxyRetry: { maxRetries: 0 },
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

test('reports the blocked rule index without exposing a matched value', async () => {
  const r = await rig([body([{ role: 'user', content: 'real-key' }])])
  try {
    await assert.rejects(r.evaluator.evaluate(definition, {}, { maxTokens: 4096 }, {}), (e: unknown) =>
      e instanceof EgressBlockedError && e.message.includes('forbidden string #0') && !e.message.includes('real-key'))
    assert.equal(r.provider.requests.length, 0)
  } finally { r.close() }
})

const sdkIntro = 'You are a coding agent powered by the m model.'
const skills = '<system-reminder>\nA skill is a reusable set of task-specific instructions.\n<available_skills>agent</available_skills>\n</system-reminder>'
const framed = (extra: object[] = []) => body([{ role: 'user', content: skills }, ...extra])
  .replace('You are a coding agent.', sdkIntro + '\\nKeep this instruction.')

test('minimal persona keeps the task, suffix and tools and leaves a usable catalog intact', () => {
  const original = JSON.parse(framed())
  original.tools.push({ type: 'function', function: { name: 'skill' } })
  original.messages[0].content = [{ type: 'text', text: sdkIntro + '\nKeep this instruction.' }]
  const expected = structuredClone(original)
  expected.messages[0].content[0].text = 'Keep this instruction.'
  assert.deepEqual(JSON.parse(minimalPersonaRequest(JSON.stringify(original), 'm', instructions)), expected)
  assert.equal(minimalPersonaRequest(framed(), 'different', instructions), framed())
  assert.equal(JSON.parse(minimalPersonaRequest(framed(), 'm', skills)).messages.at(-1).content, skills)
})

test('minimal persona changes evaluator identity and projects both capture and live before filtering', async t => {
  const options = { captureBody: framed(), forbiddenStrings: ['agent'] }
  const control = await rig([framed()], options)
  t.after(() => control.close())
  const r = await rig([framed()], { ...options, minimalPersona: true })
  t.after(() => r.close())
  assert.notEqual(r.evaluator.fingerprint(), control.evaluator.fingerprint())
  await assert.rejects(control.evaluator.evaluate(definition, {}, {}, {}), EgressBlockedError)
  assert.equal(control.provider.requests.length, 0)
  await r.evaluator.evaluate(definition, {}, {}, {})
  assert.equal(r.provider.requests.length, 1)
  assert.equal(r.provider.requests[0], r.standIn.requests[0])
  assert.deepEqual(JSON.parse(r.provider.requests[0]!).messages, [
    { role: 'system', content: 'Keep this instruction.' }, { role: 'user', content: instructions },
  ])
})

test('an actual username or credential outside fixed context is still blocked', async t => {
  for (const content of ['/home/agent/private', 'real-key']) {
    const r = await rig([framed([{ role: 'assistant', content }])], {
      minimalPersona: true, captureBody: framed(), forbiddenStrings: ['agent', 'real-key'],
    })
    t.after(() => r.close())
    await assert.rejects(r.evaluator.evaluate(definition, {}, {}, {}), (e: unknown) =>
      e instanceof EgressBlockedError && e.rules.includes('forbidden-content'))
    assert.equal(r.provider.requests.length, 0)
  }
})
