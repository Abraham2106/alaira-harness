/** Local OpenAI-compatible routes authenticate without a user's cloud credential. */
import { afterEach, expect, it } from 'vitest'
import { PiAiAdapter } from '../src/adapter.ts'
import { resolveProfiles } from '../src/config.ts'
import { memoryAuth } from './auth-double.ts'
import { closeMockServers, mockServer, textEvents } from './mock-server.ts'

afterEach(closeMockServers)
it('streams through the actual pi-ai protocol using the public Ollama placeholder header', async () => {
  const server = await mockServer([{ events: textEvents }])
  const adapter = new PiAiAdapter({
    profiles: () => resolveProfiles({ 'alaira-ollama': {
      displayName: 'Ollama local', api: 'openai-completions', baseURL: server.url,
      headers: { Authorization: 'Bearer ollama' },
      models: [{ id: 'installed:4b', contextWindow: 4096, maxTokens: 2048, input: ['text'], reasoningEfforts: false }],
      compat: { supportsStore: false, supportsDeveloperRole: false, supportsReasoningEffort: false, maxTokensField: 'max_tokens' },
    } }),
    resolveApiKey: async () => undefined,
    auth: memoryAuth(),
  })
  const chunks = []
  for await (const chunk of adapter.stream({ provider: 'alaira-ollama', model: 'installed:4b', messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }], tools: [{ name: 'lookup', description: 'Look up', parameters: { type: 'object', properties: {} } }] })) chunks.push(chunk)
  expect(chunks).toContainEqual(expect.objectContaining({ type: 'text-delta', text: 'hello' }))
  expect(server.headers[0]?.authorization).toBe('Bearer ollama')
  expect(server.requests[0]).toMatchObject({ model: 'installed:4b', stream: true, tools: [{ type: 'function', function: { name: 'lookup' } }] })
}, 20_000)
