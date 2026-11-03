import { expect, it, vi } from 'vitest'
import { planModelProfile, type FactoryPolicy } from '../src/model-factory.ts'
import { annotateLibraryFits, fitVerdict, FIT_LABEL, type QvacFitSdk } from '../src/fit-verdict.ts'
import type { LibraryEntry } from '../src/library.ts'

const policy: FactoryPolicy = { contextWindow: 65536, maxTokens: 8192, minimumContext: 16384, memoryReserveMiB: 512, kvMemoryFraction: 0.5, device: 'NVIDIA GeForce RTX 2050' }
const hardware = { ramTotalBytes: 16329850880, ramAvailableBytes: 16329850880, gpus: [{ name: 'AMD Radeon(TM) Graphics', vramBytes: 8 * 1024 ** 3 }, { name: policy.device, vramBytes: 4 * 1024 ** 3 }] }
const nemotron: LibraryEntry = { id: 'c9fe6d4a-e124-45e5-a3e3-71e38f727924', name: 'Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf', path: 'Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf', size: 6180446208, sha256: 'c8af2b8aea10a690a1d9491db744a9446660173cb38fc489612b556615a69612', format: 'GGUF', engine: 'gguf', external: false }
const sliding = Array.from({ length: 42 }, (_, layer) => layer % 6 !== 5)
const info = { architecture: 'gemma4', quantization: 'Q4_K_M', context: 65536, embeddedTemplate: true, layers: 42, heads: 2, key: 512, value: 512, window: 512, sliding, keySwa: 256, valueSwa: 256 }
const assessedAt = '2026-11-01T06:00:00.000Z'

function nemotronProfile() {
  return planModelProfile(nemotron, info, hardware, policy, 'b11870')
}

it('estimates Nemotron Q4 on the pinned 4 GB RTX 2050 without calling it fast', () => {
  const profile = nemotronProfile()
  expect(profile.device).toBe(policy.device)
  expect(profile.hardware.gpuVramBytes).toBe(4 * 1024 ** 3)
  expect(profile.contextWindow).toBe(65536)
  expect(profile.kvEstimateBytes).toBe(1017741312)
  const fit = fitVerdict({ profile, weightBytes: nemotron.size, ramAvailableBytes: hardware.ramAvailableBytes, reserveMiB: 512, kvMemoryFraction: 0.5, gpuLayers: -1, engine: 'llamacpp', assessedAt })
  expect(fit.state).toBe('muy ajustado')
  expect(fit.assessedAt).toBe(assessedAt)
  expect(fit.label).toBe(FIT_LABEL)
  expect(fit.reason).toContain(FIT_LABEL)
  expect(fit.reason).toContain('6180446208')
  expect(fit.reason).toContain('1017741312')
  expect(fit.reason).toContain(policy.device)
  expect(fit.weightsOnGpuBytes).toBe(2740355072)
  expect(fit.weightsOnRamBytes).toBe(3440091136)
  expect(fit.kvOnGpuBytes).toBe(1017741312)
  expect(fit.kvOnRamBytes).toBe(0)
  expect(fit.offload).toBe('auto')
  expect(fit.reason).not.toMatch(/es rápido/i)
})

it('keeps a small variant inside the same reserve and calls the fit probable', () => {
  const profile = planModelProfile({ ...nemotron, size: 1_185_376 }, { ...info, context: 2048, layers: 5, key: 8, value: 8, sliding: undefined, keySwa: undefined, valueSwa: undefined }, hardware, policy, 'b11870')
  expect(profile.contextWindow).toBe(2048)
  const fit = fitVerdict({ profile, weightBytes: 1_185_376, ramAvailableBytes: hardware.ramAvailableBytes, reserveMiB: 512, kvMemoryFraction: 0.5, gpuLayers: -1, engine: 'llamacpp', assessedAt })
  expect(fit.state).toBe('probablemente cabe')
  expect(fit.contextWindow).toBe(2048)
})

it('refuses a variant whose offloaded weights exceed RAM after the reserve', () => {
  const profile = nemotronProfile()
  const fit = fitVerdict({ profile, weightBytes: 20 * 1024 ** 3, ramAvailableBytes: 2 * 1024 ** 3, reserveMiB: 512, kvMemoryFraction: 0.5, gpuLayers: -1, engine: 'llamacpp', assessedAt })
  expect(fit.state).toBe('no cabe')
})

it('stays unknown when KV dimensions or a layer cap are missing', () => {
  const profile = planModelProfile(nemotron, { ...info, key: undefined }, hardware, policy, 'b11870')
  expect(fitVerdict({ profile, weightBytes: nemotron.size, ramAvailableBytes: hardware.ramAvailableBytes, reserveMiB: 512, kvMemoryFraction: 0.5, gpuLayers: -1, engine: 'llamacpp', assessedAt }).state).toBe('desconocido')
  expect(fitVerdict({ weightBytes: null, ramAvailableBytes: hardware.ramAvailableBytes, reserveMiB: 512, kvMemoryFraction: 0.5, gpuLayers: -1, engine: 'llamacpp', assessedAt }).state).toBe('desconocido')
  expect(fitVerdict({ profile: nemotronProfile(), weightBytes: nemotron.size, ramAvailableBytes: hardware.ramAvailableBytes, reserveMiB: 512, kvMemoryFraction: 0.5, gpuLayers: 12, engine: 'llamacpp', assessedAt }).state).toBe('desconocido')
  expect(fitVerdict({ profile: nemotronProfile(), weightBytes: nemotron.size, ramAvailableBytes: hardware.ramAvailableBytes, reserveMiB: 512, kvMemoryFraction: 0.5, gpuLayers: -1, engine: 'llamacpp', assessedAt, error: 'GPU is unavailable' }).state).toBe('desconocido')
})

it('puts every byte in RAM when offload is disabled', () => {
  const profile = nemotronProfile()
  const fit = fitVerdict({ profile, weightBytes: nemotron.size, ramAvailableBytes: 2 * 1024 ** 3, reserveMiB: 512, kvMemoryFraction: 0.5, gpuLayers: 0, engine: 'llamacpp', assessedAt })
  expect(fit.state).toBe('no cabe')
  expect(fit.offload).toBe('cpu')
  expect(fit.weightsOnGpuBytes).toBe(0)
})

it('keeps the local verdict when QVAC exposes assessModelFit', async () => {
  const profile = nemotronProfile()
  const assessModelFit = vi.fn(async () => ({ verdict: 'likely-fits', assumptions: ['headroom policy interactive-v1'], reasons: ['native floor only'] }))
  const sdk: QvacFitSdk = { assessModelFit }
  const [row] = await annotateLibraryFits([{ ...nemotron, sha256: 'a'.repeat(64) }], {
    preview: async () => profile,
    hardware: { ...hardware, ramAvailableBytes: 2 * 1024 ** 3 },
    policy,
    gpuLayers: -1,
    engine: 'llamacpp',
    now: new Date(assessedAt),
    qvacSdk: sdk,
    qvacContextWindow: 4096,
    qvacDevice: 'cpu',
    qvacTimeoutMs: 1000,
  })
  expect(row?.fit.state).toBe('no cabe')
  expect(row?.fit.qvac?.source).toBe('assessModelFit')
  expect(row?.fit.qvac?.verdict).toBe('likely-fits')
  expect(row?.fit.qvac?.uncertainty).toContain('no sustituye')
  expect(row?.fit.qvac?.assessedAt).toBe(assessedAt)
  expect(assessModelFit).toHaveBeenCalledOnce()
})

it('omits the QVAC label when the SDK does not expose assessModelFit', async () => {
  const [row] = await annotateLibraryFits([nemotron], {
    preview: async () => { throw new Error('metadata missing') },
    hardware,
    policy,
    gpuLayers: -1,
    engine: 'llamacpp',
    now: new Date(assessedAt),
    qvacSdk: {},
    qvacContextWindow: 4096,
    qvacDevice: 'gpu',
  })
  expect(row?.fit.state).toBe('desconocido')
  expect(row?.fit.reason).toContain('metadata missing')
  expect(row?.fit.qvac).toBeUndefined()
})
