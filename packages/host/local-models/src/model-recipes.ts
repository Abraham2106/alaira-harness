/** Curated portable declarations; a declared engine is not a native compatibility certification. */
import type { ModelDefinition } from './model-definitions.ts'

/** Official MIT GGUF, source and digest verified against the publisher API on 2026-11-02.
 * The embedded GGUF template is retained; no remote code or training scaffold is executed.
 * Temperature/top-p are the publisher's precise-coding recipe subset supported by this bridge.
 * Context/output are bounded application defaults, not the publisher's benchmark configuration.
 */
export const BUILTIN_MODEL_DEFINITIONS: readonly ModelDefinition[] = [{
  version: 1,
  model: 'ornith-ai/Ornith-1.5-9B',
  variants: [{
    sha256: '70c112196e0b7023803c9762752e46d29e612a92c83f995bc3ba1ceb07e8fab6',
    format: 'gguf',
    engines: ['llamacpp', 'ollama'],
    source: { repo: 'ornith-ai/Ornith-1.5-9B-GGUF', revision: 'abdd624b12ebf020b767fff532ff44fe552b28c3', file: 'Ornith-1.5-9B-Q4_K_M.gguf' },
    capabilities: { toolCalling: 'declared', vision: 'unknown' },
    defaults: { load: { contextWindow: 16384 }, generation: { maxTokens: 2048, temperature: 0.6, topP: 0.95, thinking: true } },
  }],
}]
