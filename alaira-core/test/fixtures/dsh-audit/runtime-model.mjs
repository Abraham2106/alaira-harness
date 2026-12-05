// Keyless SDK conformance fixture. The only configured call has no effect and must be denied by policy.
class AuditFixtureAdapter {
  calls = 0
  providerInfo(provider) { return { id: provider, name: provider } }
  providerRetryPolicy() { return undefined }
  imageRequestPricing() { return undefined }
  imageRequestTarget(_provider, _model, image) { return { width: image.width, height: image.height, maxBytes: image.bytes } }
  listModels() { return Promise.resolve([{ id: 'clean', name: 'clean' }, { id: 'denied', name: 'denied' }]) }
  resolveModel(provider, model) { return Promise.resolve({ provider, id: model, name: model }) }
  async prepareCall(provider, model, signal) {
    return { model: await this.resolveModel(provider, model, signal), stream: options => this.stream(model, options) }
  }
  async *stream(model, options) {
    this.calls++
    if (model === 'denied' && this.calls === 1) {
      // Only request an already declared, harmless lookup. It must not execute in the locked deployment.
      const name = (options.tools ?? []).map(tool => tool.name).find(name => /working_directory|get_cwd|read/.test(name))
      if (!name) throw new Error('no harmless fixture tool present in the offer')
      const id = 'r2-fixture-call'
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id, name, argumentsDelta: '{}' }
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: '{}' } }
      yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
      return
    }
    const text = 'audited fixture response'
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text }
    yield { type: 'block-end', index: 0, block: { type: 'text', text } }
    yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

export const name = 'alaira-sdk-audit-fixture'
export const inject = ['llm']
export function apply(ctx) { ctx.llm.registerAdapter(['alaira-sdk-audit-fixture'], new AuditFixtureAdapter()) }
