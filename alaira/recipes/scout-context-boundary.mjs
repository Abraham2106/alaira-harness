/** Fail-closed bench-only control against automatically inherited workspace context. */
export const name = 'alaira-scout-context-boundary'
const ambient = new Set(['agent-instructions','skill-catalog','skill-content','skill-invocation'])
export function assertNoAmbientContext(messages) {
  for (const m of messages) {
    if (ambient.has(m?.source?.kind)) throw Error('Scout refused non-fixture workspace context')
  }
}
export function apply(ctx) {
  ctx.on('agent/pre-step', async ({messages}, next) => {
    assertNoAmbientContext(messages)
    const result = await next()
    if (result.kind !== 'reject') assertNoAmbientContext(result.messages)
    return result
  })
  ctx.on('agent/request', async ({agent}, next) => {
    const result = await next()
    for (const event of agent.session.snapshotEvents()) {
      const data = event.data
      assertNoAmbientContext([data, data?.message])
      if (Array.isArray(data?.inserted)) assertNoAmbientContext(data.inserted)
    }
    return result
  })
}
