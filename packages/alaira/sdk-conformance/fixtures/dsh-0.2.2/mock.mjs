// Runtime fixture equivalent to the repository's time-context mock adapter.
import { LlmAdapter } from '@deepseek-ai/dsh-llm'

class MockAdapter extends LlmAdapter {
  async *stream() {
    const text = 'time context sampled'
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text }
    yield { type: 'block-end', index: 0, block: { type: 'text', text } }
    yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

export const name = 'time-context-mock-llm'
export const inject = ['llm']

export function apply(ctx) {
  ctx.llm.registerAdapter(['time-context-mock'], new MockAdapter())
}
