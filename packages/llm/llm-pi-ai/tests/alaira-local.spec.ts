/** Local OpenAI-compatible routes authenticate without a user's cloud credential. */
import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { PiAiAdapter } from '../src/adapter.ts'
import { resolveProfiles } from '../src/config.ts'
import { memoryAuth } from './auth-double.ts'
import { closeMockServers, mockServer, textEvents } from './mock-server.ts'

afterEach(closeMockServers)
it('streams through the actual pi-ai protocol using the public Ollama placeholder header', async () => {
  const server = await mockServer([{ events: textEvents }])
  const dispatched = vi.fn()
  const adapter = new PiAiAdapter({
    profiles: () => resolveProfiles({ 'alaira-ollama': {
      displayName: 'Ollama local', api: 'openai-completions', baseURL: server.url,
      headers: { Authorization: 'Bearer ollama' },
      models: [{
        id: 'installed:4b', contextWindow: 4096, maxTokens: 2048,
        temperature: 0.4, topP: 0.85, input: ['text'], reasoningEfforts: false,
      }],
      compat: { supportsStore: false, supportsDeveloperRole: false, supportsReasoningEffort: false, maxTokensField: 'max_tokens' },
    } }),
    resolveApiKey: async () => undefined,
    auth: memoryAuth(),
    onRequestDispatch: dispatched,
  })
  const chunks = []
  for await (const chunk of adapter.stream({ provider: 'alaira-ollama', model: 'installed:4b', purpose: 'alaira-evaluation', maxTokens: 32, temperature: 0.7, messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }], tools: [{ name: 'lookup', description: 'Look up', parameters: { type: 'object', properties: {} } }] })) chunks.push(chunk)
  expect(chunks).toContainEqual(expect.objectContaining({ type: 'text-delta', text: 'hello' }))
  expect(server.headers[0]?.authorization).toBe('Bearer ollama')
  expect(server.requests[0]).not.toHaveProperty('purpose')
  expect(server.requests[0]).toMatchObject({
    model: 'installed:4b', stream: true, temperature: 0.7, top_p: 0.85, max_tokens: 32,
    tools: [{ type: 'function', function: { name: 'lookup' } }],
  })
  expect(dispatched).toHaveBeenCalledOnce()
  expect(dispatched).toHaveBeenCalledWith({
    provider: 'alaira-ollama', model: 'installed:4b', purpose: 'alaira-evaluation',
    parameters: { maxTokens: 32, temperature: 0.7, topP: 0.85 },
    tools: { names: ['lookup'], schemaSha256: expect.stringMatching(/^[a-f0-9]{64}$/) },
  })
  const wire = server.requests[0]
  if (typeof wire !== 'object' || wire === null) throw new Error('Missing recorded wire request')
  expect(dispatched.mock.calls[0]?.[0].tools.schemaSha256).toBe(
    createHash('sha256').update(JSON.stringify(Reflect.get(wire, 'tools'))).digest('hex'),
  )
}, 20_000)

it('refuses an invalid sampling default before a provider can dispatch it', () => {
  expect(() => resolveProfiles({ local: {
    api: 'openai-completions', baseURL: 'http://127.0.0.1:9/v1',
    models: [{ id: 'local', topP: 0 }],
  } })).toThrow('topP')
})

it('does not send a request when its dispatch policy rejects the payload', async () => {
  const server = await mockServer([{ events: textEvents }])
  const adapter = new PiAiAdapter({
    profiles: () => resolveProfiles({ local: {
      api: 'openai-completions', baseURL: server.url,
      models: [{ id: 'local', temperature: 0.4 }],
    } }),
    resolveApiKey: async () => 'fixture-key',
    auth: memoryAuth(),
    onRequestDispatch: () => { throw new Error('Rejected profile settings') },
  })
  const chunks = []
  for await (const chunk of adapter.stream({ provider: 'local', model: 'local', messages: [] })) chunks.push(chunk)
  expect(server.requests).toHaveLength(0)
  expect(chunks.at(-1)).toMatchObject({
    type: 'finish', reason: { kind: 'error', failure: { message: 'Rejected profile settings' } },
  })
}, 20_000)
