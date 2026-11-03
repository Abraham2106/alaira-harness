/** Activation validates engine capabilities before it changes persistent defaults. */
import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { activateLocalModel, getLocalSelection } from '../src/activation.ts'

afterEach(() => vi.unstubAllGlobals())
function fixture() {
  const services = {
    settings: { mutate: vi.fn(async () => {}), describe: () => [{ ns: 'llm-pi-ai', value: { providers: { 'alaira-ollama': { models: [{ id: 'previous:tag' }] } } }, revision: 1 }] },
    agentDefaultModel: { saveSelection: vi.fn(async () => {}), currentSelection: () => ({ provider: 'alaira-ollama', model: 'local:4b' }) },
    llm: { resolveModelInfo: vi.fn(async () => ({})) },
  }
  const ctx = new Context()
  // These are explicit service doubles for the activation's configuration writes.
  Object.defineProperty(ctx, 'get', { value: (key: keyof typeof services) => services[key] })
  return { ...services, ctx }
}

it('writes a verified local route before saving the default, with bounded context and no credential', async () => {
  const subject = fixture()
  const fetcher = vi.fn(async (_url: string, _options?: RequestInit) => Response.json({ capabilities: ['completion', 'tools'], model_info: { 'qwen3.context_length': 32768 } }))
  vi.stubGlobal('fetch', fetcher)
  const selection = await activateLocalModel(subject.ctx, { engine: 'ollama', model: 'local:4b' })
  expect(fetcher.mock.calls[0]?.[0]).toBe('http://127.0.0.1:11434/api/show')
  expect(selection.contextWindow).toBe(4096)
  expect(subject.settings.mutate).toHaveBeenCalledWith('llm-pi-ai', [expect.objectContaining({ path: ['providers', 'alaira-ollama'], value: expect.objectContaining({ baseURL: 'http://127.0.0.1:11434/v1', models: expect.arrayContaining([{ id: 'previous:tag' }]) }) })], 1)
  expect(subject.agentDefaultModel.saveSelection).toHaveBeenCalledWith({ provider: 'alaira-ollama', model: 'local:4b' })
  expect(getLocalSelection(subject.ctx)?.engine).toBe('ollama')
})

it.each([
  { capabilities: ['completion'], remote_host: 'https://ollama.com' },
  { capabilities: ['completion'] },
  { capabilities: ['embedding'] },
])('refuses remote or incompatible metadata without changing settings', async (metadata) => {
  const subject = fixture()
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(metadata)))
  await expect(activateLocalModel(subject.ctx, { engine: 'ollama', model: 'local:4b' })).rejects.toThrow()
  expect(subject.settings.mutate).not.toHaveBeenCalled()
  expect(subject.agentDefaultModel.saveSelection).not.toHaveBeenCalled()
})
