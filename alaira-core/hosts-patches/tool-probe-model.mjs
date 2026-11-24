// Deterministic model adapter for runtime tests (H2.4, H2.5): it answers with the names of the tools the agent offered
// and the system prompt it received in this call, so a test can prove what an evaluation profile exposes. No network.
class ToolProbeAdapter {
  providerInfo(provider) { return { id: provider, name: provider } }
  providerRetryPolicy() { return undefined }
  imageRequestPricing() { return undefined }
  imageRequestTarget(_provider, _model, image) { return { width: image.width, height: image.height, maxBytes: image.bytes } }
  listModels() { return Promise.resolve([{ id: 'tool-probe', name: 'tool-probe' }]) }
  resolveModel(provider, model) { return Promise.resolve({ provider, id: model, name: model }) }
  async prepareCall(provider, model, signal) { return { model: await this.resolveModel(provider, model, signal), stream: options => this.stream(options) } }
  async *stream(options) {
    const system = (options.messages ?? []).filter(message => message.role === 'system')
      .flatMap(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text)).join(String.fromCharCode(10))
    const text = JSON.stringify({ tools: (options.tools ?? []).map(tool => tool.name).sort(), system })
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text }
    yield { type: 'block-end', index: 0, block: { type: 'text', text } }
    yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

export const name = 'alaira-tool-probe-llm'
export const inject = ['llm']
export function apply(ctx) { ctx.llm.registerAdapter(['alaira-tool-probe'], new ToolProbeAdapter()) }
