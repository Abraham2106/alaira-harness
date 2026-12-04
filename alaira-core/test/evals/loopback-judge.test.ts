/** Loopback judge contract tests use only an ephemeral node:http fixture; no external model or network calls. */
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { test, type TestContext } from 'node:test'
import { LoopbackJudge } from '../../src/hosts/judge-loopback/judge.ts'
import type { JudgeRequest } from '../../src/evals/ports.ts'

interface FixtureReply {
  readonly status?: number
  readonly headers?: Readonly<Record<string, string>>
  readonly body: unknown
}
interface Endpoint {
  readonly baseUrl: string
  readonly requests: { readonly headers: IncomingMessage['headers'], readonly path: string | undefined, readonly body: unknown }[]
  close(): Promise<void>
}

async function startEndpoint(
  handler: (request: IncomingMessage, body: unknown, response: ServerResponse) => void | Promise<void>,
  context: TestContext,
): Promise<Endpoint> {
  const requests: { headers: IncomingMessage['headers'], path: string | undefined, body: unknown }[] = []
  const server: Server = createServer((request, response) => {
    void (async () => {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      let body: unknown
      if (chunks.length > 0) body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      requests.push({ headers: request.headers, path: request.url, body })
      await handler(request, body, response)
    })().catch(error => {
      response.statusCode = 500
      response.end(error instanceof Error ? error.message : 'fixture error')
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject)
      resolve()
    })
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('fixture server did not bind a TCP port')
  const endpoint: Endpoint = {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve())
      server.closeAllConnections()
    }),
  }
  context.after(() => endpoint.close())
  return endpoint
}

function request(): JudgeRequest {
  return {
    input: 'Source fixture: the requested quantity is 3.',
    answer: '{"quantity":3}',
    rubric: 'Check whether the answer gives the requested quantity.',
  }
}

function completion(
  content: string,
  finishReason = 'stop',
  usage: unknown = { prompt_tokens: 11, completion_tokens: 5 },
  includeUsage = true,
): FixtureReply {
  return {
    body: {
      choices: [{ message: { content }, finish_reason: finishReason }],
      ...(includeUsage ? { usage } : {}),
    },
  }
}

function reply(response: ServerResponse, fixture: FixtureReply): void {
  response.writeHead(fixture.status ?? 200, { 'content-type': 'application/json', ...fixture.headers })
  response.end(JSON.stringify(fixture.body))
}

test('posts the explicit model settings, strict schema and messages; parses and meters a valid verdict', async context => {
  const endpoint = await startEndpoint((_request, _body, response) => reply(response, completion(
    '{"explanation":"The source states 3 and the answer gives 3.","verdict":"correct"}',
  )), context)
  const judge = new LoopbackJudge(endpoint.baseUrl, 'local', 'fixture-judge', 'weights-fixture')
  assert.equal(judge.identity, 'local/fixture-judge')
  assert.equal(judge.fingerprint(), new LoopbackJudge(endpoint.baseUrl, 'local', 'fixture-judge', 'weights-fixture').fingerprint())

  const result = await judge.judge(request(), new AbortController().signal)
  assert.equal(result.status, 'ok')
  if (result.status !== 'ok') return
  assert.deepEqual(result.verdict, { explanation: 'The source states 3 and the answer gives 3.', verdict: 'correct' })
  assert.deepEqual(result.cost, { unit: 'tokens', total: 16, modelCalls: 1, complete: true })

  const observed = endpoint.requests[0]
  assert.ok(observed)
  assert.equal(observed.path, '/v1/chat/completions')
  assert.equal(observed.headers.authorization, undefined)
  const payload = observed.body as Record<string, unknown>
  assert.equal(payload.model, 'fixture-judge')
  assert.equal(payload.temperature, 0)
  assert.equal(payload.max_tokens, 1024)
  assert.equal(payload.stream, false)
  const messages = payload.messages as readonly { role: string, content: string }[]
  assert.deepEqual(messages.map(message => message.role), ['system', 'user'])
  const responseFormat = payload.response_format as { type?: unknown, json_schema?: { schema?: Record<string, unknown>, strict?: unknown } }
  assert.equal(responseFormat.type, 'json_schema')
  assert.equal(responseFormat.json_schema?.strict, true)
  assert.equal(responseFormat.json_schema?.schema?.additionalProperties, false)
  assert.deepEqual(responseFormat.json_schema?.schema?.required, ['explanation', 'verdict'])
})

test('rejects a response that violates the declared verdict schema as invalid-output', async context => {
  const endpoint = await startEndpoint((_request, _body, response) => reply(response, completion(
    '{"explanation":"The answer is wrong.","verdict":"maybe","extra":true}',
  )), context)
  const result = await new LoopbackJudge(endpoint.baseUrl, 'local', 'fixture-judge').judge(request(), new AbortController().signal)
  assert.equal(result.status, 'failed')
  if (result.status === 'failed') assert.equal(result.reason, 'invalid-output')
})

test('maps a length finish reason to truncated even if the JSON content parses', async context => {
  const endpoint = await startEndpoint((_request, _body, response) => reply(response, completion(
    '{"explanation":"Looks correct.","verdict":"correct"}', 'length',
  )), context)
  const result = await new LoopbackJudge(endpoint.baseUrl, 'local', 'fixture-judge').judge(request(), new AbortController().signal)
  assert.equal(result.status, 'failed')
  if (result.status === 'failed') assert.equal(result.reason, 'truncated')
})

test('keeps a valid verdict but marks missing token usage incomplete', async context => {
  const endpoint = await startEndpoint((_request, _body, response) => reply(response, completion(
    '{"explanation":"The answer matches the source.","verdict":"correct"}', 'stop', undefined, false,
  )), context)
  const result = await new LoopbackJudge(endpoint.baseUrl, 'local', 'fixture-judge').judge(request(), new AbortController().signal)
  assert.equal(result.status, 'ok')
  if (result.status === 'ok') {
    assert.equal(result.cost.complete, false)
    assert.equal(result.cost.modelCalls, 1)
  }
})

test('blocks redirects and does not contact the redirect target', async context => {
  let targetHits = 0
  const target = await startEndpoint((_request, _body, response) => {
    targetHits++
    reply(response, completion('{"explanation":"Should not be reached.","verdict":"correct"}'))
  }, context)
  const redirector = await startEndpoint((_request, _body, response) => {
    response.writeHead(302, { location: `${target.baseUrl}/v1/chat/completions` })
    response.end()
  }, context)
  const result = await new LoopbackJudge(redirector.baseUrl, 'local', 'fixture-judge').judge(request(), new AbortController().signal)
  assert.equal(result.status, 'failed')
  if (result.status === 'failed') assert.equal(result.reason, 'transport')
  assert.equal(targetHits, 0)
  assert.equal(redirector.requests.length, 1)
})

test('accepts only IPv4/IPv6 loopback origins without credentials, paths or queries', () => {
  for (const baseUrl of [
    'http://localhost:8080', 'http://0.0.0.0:8080', 'http://127.0.0.1.evil.com:8080',
    'https://127.0.0.1:8080', 'http://user@127.0.0.1:8080', 'http://127.0.0.1:8080/path',
    'http://127.0.0.1:8080?route=other',
  ]) assert.throws(() => new LoopbackJudge(baseUrl, 'local', 'fixture-judge'))
})

test('propagates an already-aborted signal without making an HTTP request', async context => {
  const endpoint = await startEndpoint((_request, _body, response) => reply(response, completion(
    '{"explanation":"Should not be reached.","verdict":"correct"}',
  )), context)
  const signal = AbortSignal.abort()
  await assert.rejects(
    new LoopbackJudge(endpoint.baseUrl, 'local', 'fixture-judge').judge(request(), signal),
    (error: unknown) => error instanceof Error && error.name === 'AbortError',
  )
  assert.equal(endpoint.requests.length, 0)
})
