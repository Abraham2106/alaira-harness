/** Built into the test image only, with one SDK transport scoped to its process. */
export function installPrivateModelFixture(ctx, transport) {
  const provider = 'alaira-keyless-fixture'
  ctx.llm.registerAdapter([provider], {
    providerInfo: id => ({ id, name: id }),
    providerRetryPolicy: () => undefined,
    imageRequestPricing: () => undefined,
    listModels: async () => [{ id: 'fixture', name: 'fixture' }],
    resolveModel: async (providerId, id) => ({ provider: providerId, id, name: id }),
    async prepareCall(providerId, id, signal) {
      if (providerId !== provider || id !== 'fixture') throw new Error('Invalid keyless fixture route')
      const model = await this.resolveModel(providerId, id)
      return {
        model,
        async *stream() {
          const response = await transport.request('alaira/keylessFixtureModel', { ordinal: 1 }, signal)
          if (!response || typeof response.text !== 'string' || Buffer.byteLength(response.text) > 256) {
            throw new Error('Invalid keyless fixture response')
          }
          const { text } = response
          yield { type: 'block-start', index: 0, blockType: 'text' }
          yield { type: 'text-delta', index: 0, text }
          yield { type: 'block-end', index: 0, block: { type: 'text', text } }
          yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  })
}
