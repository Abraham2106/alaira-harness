import { expect, it } from '../harness.ts'
import { assertCampaignModelIdentityPinned, normalizeCampaignModelIdentity, resolveCampaignModelIdentity } from '../../src/tasks/campaign-evaluator.ts'
import type { DriverModelIdentity, ModelDriverPort } from '../../src/tasks/ports.ts'

const metadata = { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } }
const full = { source: 'artifact-sha256', engine: 'fixture', digest: 'a'.repeat(64), version: '1', device: 'CPU' } as const

it('compares every native identity value without depending on property order or skipping a resolver read', async () => {
  let observed: DriverModelIdentity | undefined
  let probes = 0
  const driver: ModelDriverPort = { metadata, async resolveNativeModelIdentity() { probes++; return observed } }
  const pinned = normalizeCampaignModelIdentity(full)
  observed = { device: 'CPU', version: '1', digest: full.digest, engine: 'fixture', source: 'artifact-sha256' }
  await assertCampaignModelIdentityPinned(pinned, driver, 'fixture', 'fixture')
  const changes = [undefined, { ...full, source: 'artifact-set-sha256' }, { ...full, engine: 'other' },
    { ...full, digest: 'b'.repeat(64) }, { ...full, version: '2' }, { ...full, device: 'GPU' },
    { source: full.source, engine: full.engine, digest: full.digest, device: full.device }] as const
  for (observed of changes) {
    await expect(assertCampaignModelIdentityPinned(pinned, driver, 'fixture', 'fixture'))
      .rejects.toThrow('Native model identity changed')
  }
  expect(probes).toBe(1 + changes.length)
})

it('allows route-only observations but does not drop later evidence or tolerate extra pinned fields', async () => {
  const noNative: ModelDriverPort = { metadata }
  const pinned = await resolveCampaignModelIdentity(noNative, 'fixture', 'fixture')
  await assertCampaignModelIdentityPinned(pinned, noNative, 'fixture', 'fixture')
  await expect(assertCampaignModelIdentityPinned(pinned, { metadata, async resolveNativeModelIdentity() { return full } }, 'fixture', 'fixture'))
    .rejects.toThrow('Native model identity changed')
  const stale = { ...pinned, extra: 'not a normalized identity' }
  await expect(assertCampaignModelIdentityPinned(stale, noNative, 'fixture', 'fixture'))
    .rejects.toThrow('Native model identity changed')
})
