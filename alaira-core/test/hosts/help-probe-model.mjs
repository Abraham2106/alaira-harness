// Deterministic model adapter for the help-components runtime test (no network). The first reply is a final answer;
// every later reply reports what reached this request: the last budget-meter note and whether the exit-check
// reminder was among the user messages. Each call reports 5 input and 1 output tokens.
const textOf = message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n')

class HelpProbeAdapter {
  calls = 0
  providerInfo(provider) { return { id: provider, name: provider } }
  providerRetryPolicy() { return undefined }
  imageRequestPricing() { return undefined }
  imageRequestTarget(_provider, _model, image) { return { width: image.width, height: image.height, maxBytes: image.bytes } }
  listModels() { return Promise.resolve([{ id: 'help-probe', name: 'help-probe' }]) }
  resolveModel(provider, model) { return Promise.resolve({ provider, id: model, name: model }) }
  async prepareCall(provider, model, signal) { return { model: await this.resolveModel(provider, model, signal), stream: options => this.stream(options) } }
  async *stream(options) {
    this.calls++
    const users = (options.messages ?? []).filter(message => message.role === 'user').map(textOf)
    const meters = users.map(text => /Task input-token budget: (\d+) of (\d+) used/.exec(text)).filter(match => match !== null)
    const checked = users.some(text => text.includes('Before you finish, check your answer'))
    const last = meters.at(-1)
    const text = this.calls === 1 ? `draft meter=${last ? last[1] + '/' + last[2] : 'none'}`
      : `checked=${checked} meter=${last ? last[1] + '/' + last[2] : 'none'} notes=${meters.length}`
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text }
    yield { type: 'block-end', index: 0, block: { type: 'text', text } }
    yield { type: 'usage', usage: { inputTokens: 5, outputTokens: 1 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

export const name = 'alaira-help-probe-llm'
export const inject = ['llm']
export function apply(ctx) { ctx.llm.registerAdapter(['alaira-help-probe'], new HelpProbeAdapter()) }
