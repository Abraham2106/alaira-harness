import type { ModelDefaults } from './model-definitions.ts'
/** Verified local-engine activation through Harness's existing settings and LLM seams. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type {} from '@deepseek-ai/dsh-llm'

const OLLAMA = 'http://127.0.0.1:11434'

/** Local model selection persisted by the normal default-model owner. */
export interface LocalSelection {
  engine: 'ollama' | 'qvac' | 'llamacpp'
  model: string
  provider: string
}

/** Read the configured local default without modifying existing conversations.
 * @param ctx Host context with the optional default-model owner.
 * @returns The persisted local selection, or null for a different provider.
 */
export function getLocalSelection(ctx: Context): LocalSelection | null {
  const selection = ctx.get('agentDefaultModel')?.currentSelection()
  if (selection?.provider !== 'alaira-ollama' && selection?.provider !== 'alaira-qvac' && selection?.provider !== 'alaira-llamacpp') return null
  return { engine: selection.provider === 'alaira-ollama' ? 'ollama' : selection.provider === 'alaira-qvac' ? 'qvac' : 'llamacpp', model: selection.model, provider: selection.provider }
}

/** Validate a locally installed Ollama model before publishing it as Harness's default.
 * @param ctx Host plugin context with settings and LLM services.
 * @param request Exact engine and installed model id.
 * @param contextLimit Configured upper bound on the local model's context.
 * @returns Persisted default selection and engine-reported capabilities.
 */
export async function activateLocalModel(ctx: Context, request: { engine: string; model: string }, contextLimit = 4096, generation: ModelDefaults['generation'] = {}, publishDefault = true): Promise<LocalSelection & { capabilities: { tools: boolean; vision: boolean }; contextWindow: number }> {
  if (!Number.isInteger(contextLimit) || contextLimit < 128 || contextLimit > 131072) throw new RangeError('Ollama context limit must be an integer from 128 to 131072.')
  if (request.engine !== 'ollama') throw new Error('This activation path requires Ollama; use the native QVAC adapter for GGUF models.')
  if (typeof request.model !== 'string' || request.model.length === 0 || request.model.length > 512 || /[\u0000-\u001f]/.test(request.model)) throw new Error('A valid installed model id is required.')
  const response = await fetch(`${OLLAMA}/api/show`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: request.model }), signal: AbortSignal.timeout(15_000), redirect: 'error',
  })
  if (!response.ok) throw new Error(`Ollama cannot inspect this installed model (${String(response.status)}).`)
  const data: unknown = await response.json()
  if (typeof data !== 'object' || data === null) throw new Error('Ollama returned invalid model metadata.')
  const info = data as Record<string, unknown>
  if (info['remote_host'] || info['remote_model'] || /(?:^|[:/-])cloud(?:$|[:/-])/i.test(request.model)) throw new Error('Cloud-backed Ollama models are excluded from local activation.')
  const capabilities = Array.isArray(info['capabilities']) ? info['capabilities'] : []
  if (!capabilities.includes('completion')) throw new Error('The installed model does not advertise text completion.')
  if (!capabilities.includes('tools')) throw new Error('Harness requires a model with tool calling. This model does not advertise tools in Ollama.')
  const modelInfo = typeof info['model_info'] === 'object' && info['model_info'] !== null ? info['model_info'] as Record<string, unknown> : {}
  const capacity = Object.entries(modelInfo).find(([key, value]) => key.endsWith('.context_length') && typeof value === 'number' && value > 0)?.[1]
  // Bound local memory use instead of inheriting the adapter's 262k default.
  const contextWindow = typeof capacity === 'number' ? Math.min(contextLimit, capacity) : contextLimit
  const settings = ctx.get('settings')
  const defaults = ctx.get('agentDefaultModel')
  const llm = ctx.get('llm')
  if (!settings || !defaults || !llm) throw new Error('Harness local activation services are unavailable.')
  const provider = 'alaira-ollama'
  const descriptor = settings.describe().find(row => row.ns === 'llm-pi-ai')
  if (!descriptor) throw new Error('The Harness multi-provider adapter is not mounted.')
  const value = descriptor.value as { providers?: Record<string, { models?: { id: string }[] }> }
  // Keep prior local routes available to conversations that already captured them.
  const previousModels = value.providers?.[provider]?.models ?? []
  const model = { id: request.model, name: request.model, contextWindow, maxTokens: Math.min(generation.maxTokens ?? 2048, Math.floor(contextWindow / 2)), ...generation.temperature === undefined ? {} : { temperature: generation.temperature }, ...generation.topP === undefined ? {} : { topP: generation.topP }, input: capabilities.includes('vision') ? ['text', 'image'] : ['text'], reasoningEfforts: false }
  await settings.mutate('llm-pi-ai', [{ op: 'set', path: ['providers', provider], value: {
    displayName: 'Ollama local', api: 'openai-completions', baseURL: `${OLLAMA}/v1`,
    // OpenAI clients require a nonsecret key/header; local Ollama ignores it.
    headers: { Authorization: 'Bearer ollama' },
    models: [...previousModels.filter(previous => previous.id !== request.model), model],
    compat: { supportsStore: false, supportsDeveloperRole: false, supportsReasoningEffort: false, maxTokensField: 'max_tokens' },
  } }], descriptor.revision)
  await llm.resolveModelInfo(provider, request.model)
  if (publishDefault) await defaults.saveSelection({ provider, model: request.model })
  return { engine: 'ollama', model: request.model, provider, capabilities: { tools: true, vision: capabilities.includes('vision') }, contextWindow }
}
