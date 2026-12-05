import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { installPrivateModelFixture } from './private-model-keyless-adapter.mjs'
import { privateModelSdkOverlay } from './build-private-model-sdk-overlay.mjs'

test('overlay only installs model fixture after audited policy is present', async () => {
  const sdk = await readFile(new URL('../../../packages/sdk/server/src/index.ts', import.meta.url), 'utf8')
  const overlay = privateModelSdkOverlay(sdk)
  assert.match(overlay, /if \(!evaluationPolicy\).*\n  installPrivateModelFixture\(ctx, transport\)/)
  assert.throws(() => privateModelSdkOverlay(sdk.replace('Required SDK evaluation policy is unavailable', 'different source')), /anchors/)
  assert.throws(() => privateModelSdkOverlay(sdk + sdk), /anchors/)
})

test('adapter forwards its sole fixed call and never accepts route or input overrides', async () => {
  let adapter
  let call
  const signal = new AbortController().signal
  installPrivateModelFixture({ llm: { registerAdapter: (ids, value) => {
    assert.deepEqual(ids, ['alaira-keyless-fixture'])
    adapter = value
  } } }, {
    request: async (...args) => {
      call = args
      return { text: 'from bound host' }
    },
  })
  await assert.rejects(adapter.prepareCall('unexpected', 'fixture', signal), /route/)
  await assert.rejects(adapter.prepareCall('alaira-keyless-fixture', 'unexpected', signal), /route/)
  assert.equal(call, undefined)
  const prepared = await adapter.prepareCall('alaira-keyless-fixture', 'fixture', signal)
  const chunks = await Array.fromAsync(prepared.stream({ ignored: 'not sent' }))
  assert.deepEqual(call, ['alaira/keylessFixtureModel', { ordinal: 1 }, signal])
  assert.equal(chunks.find(x => x.type === 'text-delta').text, 'from bound host')
})
