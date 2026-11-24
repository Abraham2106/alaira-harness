// @vitest-environment jsdom
/** Local setup stays usable without credentials and only downloads exact files. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { LocalModelsSection } from '../src/client/LocalModelsSection.tsx'
import { localModelsEn } from '../src/client/local-models-copy.ts'
import { localRequest } from '../src/client/local-models-api.ts'
import type { LocalSnapshot, LocalFiles } from '../src/client/local-models-api.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const snapshot: LocalSnapshot = {
  engines: [{ id: 'ollama', name: 'Ollama', available: true, models: [{ id: 'qwen3:4b', name: 'qwen3:4b', size: 2e9 }], installUrl: 'https://ollama.com/download' }],
  library: [], hardware: { cpu: 'test CPU', ramTotalBytes: 16e9, ramAvailableBytes: 10e9, gpus: [] },
  settings: { modelsRoot: 'C:\\Models' }, selected: null, downloads: [],
}
function fixture(
  data = snapshot,
  failure?: Error,
  files?: LocalFiles,
  perform?: (path: string, body: object) => Promise<unknown>,
  filesFailure?: Error,
  addresses?: string[],
) {
  const request = vi.fn(perform ?? (async () => ({})))
  const props = {
    request, t: (key: keyof typeof localModelsEn) => localModelsEn[key], close: () => {},
    useSessions: (select: (state: { byId: Record<string, never> }) => unknown) => select({ byId: {} }),
    useResource: (address: string) => { addresses?.push(address); return address.includes('alaira-models')
      ? { status: failure ? 'failed' : 'live', value: data, failure }
      : address.includes('alaira-files')
        ? filesFailure
          ? { status: 'failed' as const, value: undefined, failure: filesFailure }
          : { status: 'live' as const, value: files, failure: undefined }
        : address.includes('alaira-publishers')
          ? { status: 'live', value: { source: 'huggingface', publishers: [
            { id: 'qwen', label: 'Qwen', author: 'Qwen', query: 'Qwen', avatar: 'data:image/png;base64,QQ==', model: { id: files?.repo ?? 'Qwen/Qwen3-4B-GGUF', author: 'Qwen', downloads: 1, likes: 1, url: 'https://huggingface.co/Qwen/Qwen3-4B-GGUF' } },
            { id: 'kimi', label: 'Kimi', author: 'moonshotai', query: 'Kimi', avatar: null, model: { id: 'moonshotai/Kimi-K2-Instruct-GGUF', author: 'moonshotai', downloads: 1, likes: 1, url: 'https://huggingface.co/moonshotai/Kimi-K2-Instruct-GGUF' } },
          ] }, failure: undefined }
          : { status: 'none', value: undefined, failure: undefined } },
  } as ComponentProps<typeof LocalModelsSection>
  render(<LocalModelsSection {...props} />)
  return request
}
describe('Alaira local models', () => {
  it('shows the engine marks without replacing the accessible engine names', () => {
    fixture({ ...snapshot, engines: [
      { id: 'llamacpp', name: 'llama.cpp', available: true, models: [], installUrl: 'https://github.com/ggml-org/llama.cpp' },
      { id: 'qvac', name: 'QVAC', available: true, models: [], installUrl: 'https://qvac.tether.io' },
    ] })
    for (const name of ['llama.cpp', 'QVAC']) {
      const row = screen.getByText(name).closest('li')
      expect(row?.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/png/)
      expect(row?.textContent).toContain(name)
    }
  })
  it('keeps the library mounted and the catalogue stable when a model action completes', async () => {
    const addresses: string[] = []
    const model = { id: 'a', name: 'sample-Q4_K_M.gguf', size: 2048, format: 'GGUF', path: 'C:/models/sample.gguf' }
    fixture({ ...snapshot, library: [model] }, undefined, undefined, undefined, undefined, addresses)
    fireEvent.click(screen.getByRole('tab', { name: localModelsEn.library }))
    const details = screen.getByText(localModelsEn.details).closest('details')!
    fireEvent.click(details.querySelector('summary')!)
    fireEvent.click(screen.getAllByRole('button', { name: localModelsEn.useInChat }).at(-1)!)
    await waitFor(() => { expect(screen.getByRole('status').textContent).toBe(localModelsEn.chatReady) })
    expect(details.open).toBe(true)
    expect(addresses.filter(address => address.startsWith('dsh-resource://alaira-models/'))).toEqual(
      expect.arrayContaining(['dsh-resource://alaira-models/state']),
    )
    expect(addresses.filter(address => address.startsWith('dsh-resource://alaira-models/')).every(address => address === 'dsh-resource://alaira-models/state')).toBe(true)
  })
  it('opens without a sign-in step and activates only an exact detected model', async () => {
    const request = fixture()
    expect(screen.queryByText(localModelsEn.intro)).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: localModelsEn.library }))
    fireEvent.click(screen.getByRole('button', { name: localModelsEn.useInChat }))
    await waitFor(() => { expect(request).toHaveBeenCalledWith('/activate', { engine: 'ollama', model: 'qwen3:4b' }) })
  })
  it('keeps computer details collapsed and removes them from the marketplace', () => {
    fixture()
    const settings = screen.getAllByText(localModelsEn.hardware)[0]?.closest('details')
    expect(settings?.open).toBe(false)
    fireEvent.click(screen.getAllByText(localModelsEn.hardware)[0]!)
    expect(settings?.open).toBe(true)
    fireEvent.click(screen.getByRole('tab', { name: localModelsEn.marketplace }))
    expect(screen.queryByText(localModelsEn.hardware)).toBeNull()
    expect(screen.getByRole('button', { name: localModelsEn.search })).toBeTruthy()
    expect(screen.getByText(localModelsEn.marketplaceHelp).closest('details')?.open).toBe(false)
    expect(screen.getByRole('button', { name: 'Qwen' })).toBeTruthy()
    expect(screen.getByText('Qwen/Qwen3-4B-GGUF')).toBeTruthy()
    expect(screen.getAllByLabelText(localModelsEn.publisher)[0]?.textContent).toBe('Qwen')
    expect(screen.getAllByLabelText(localModelsEn.downloads)[0]?.textContent).toMatch(/↓/)
    expect(screen.getAllByText(localModelsEn.gguf).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Kimi' }))
    expect((screen.getByLabelText(localModelsEn.query) as HTMLInputElement).value).toBe('Kimi')
  })
  it('keeps missing engine and empty library states explicit', () => {
    fixture({ ...snapshot, engines: [{ ...snapshot.engines[0]!, available: false, models: [] }] })
    expect(screen.getByText(localModelsEn.missing)).toBeTruthy()
    expect(screen.getByText(localModelsEn.chatNoLocalModel)).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: localModelsEn.library }))
    expect(screen.getByText(localModelsEn.noModels)).toBeTruthy()
  })
  it('explains a gated host refusal without requiring an Alaira account', () => {
    const raw = 'Catalogue HTTP 401: gated/private models may require an external account'
    fixture(snapshot, undefined, undefined, undefined, new Error(raw))
    fireEvent.click(screen.getByRole('tab', { name: localModelsEn.marketplace }))
    fireEvent.click(screen.getAllByRole('button', { name: localModelsEn.variants })[0]!)
    expect(screen.getByRole('alert').textContent).toBe(localModelsEn.gatedHost)
    expect(screen.getByText(raw).closest('details')?.open).toBe(false)
  })
  it.each([
    ['sleeping', localModelsEn.modelSleeping],
    ['unloaded', localModelsEn.modelUnloaded],
    ['loading', localModelsEn.loading],
    ['ready', localModelsEn.modelLoaded],
    ['error', localModelsEn.failed],
  ] as const)('shows %s model residency instead of installed-engine availability', (residency, label) => {
    fixture({ ...snapshot, engines: [{ ...snapshot.engines[0]!, id: 'llamacpp', name: 'llama.cpp', installed: true, available: true, residency }] })
    expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    expect(screen.queryByText(localModelsEn.ready)).toBeNull()
  })
  it('keeps background preload failure details available without adding expanded copy', () => {
    fixture({ ...snapshot, engines: [{ ...snapshot.engines[0]!, id: 'llamacpp', name: 'llama.cpp', residency: 'error', preloadError: 'Model integrity changed since registration' }] })
    const details = screen.getByText('Model integrity changed since registration').closest('details')
    expect(details?.open).toBe(false)
    fireEvent.click(details!.querySelector('summary')!)
    expect(details?.open).toBe(true)
  })
  it('keeps stale hardware visible while reporting a local service failure', () => {
    fixture(snapshot, new Error('connection refused'))
    expect(screen.getByRole('alert').textContent).toContain('connection refused')
    expect(screen.getByText('test CPU')).toBeTruthy()
  })
  it('renders a downloaded QVAC model once and activates its stable library id', async () => {
    const model = { id: 'library-uuid', name: 'sample-Q4_K_M.gguf', size: 2e9, format: 'GGUF' }
    const request = fixture({ ...snapshot, library: [model], engines: [{ id: 'qvac', name: 'QVAC', available: true, models: [model], installUrl: 'https://docs.qvac.tether.io/sdk/' }] })
    fireEvent.click(screen.getByRole('tab', { name: localModelsEn.library }))
    expect(screen.getAllByText(model.name.replace(/\.gguf$/i, ''))).toHaveLength(1)
    fireEvent.click(screen.getByText(localModelsEn.moreActions))
    fireEvent.click(screen.getByRole('button', { name: `${localModelsEn.activate} · QVAC` }))
    await waitFor(() => { expect(request).toHaveBeenCalledWith('/activate', { engine: 'qvac', model: model.id }) })
    expect(screen.getByRole('button', { name: localModelsEn.unregister })).toBeTruthy()
  })
  it('prepares a downloaded GGUF for chat without requiring an installed engine', async () => {
    const model = { id: 'nemotron-library-id', name: 'Nemotron-Q4_K_M.gguf', size: 6180446208, format: 'GGUF', sha256: 'a'.repeat(64) }
    const request = fixture({ ...snapshot, library: [model], engines: [{ id: 'llamacpp', name: 'llama.cpp', installed: false, available: false, models: [], installUrl: 'https://github.com/ggml-org/llama.cpp/releases' }] })
    fireEvent.click(screen.getByRole('tab', { name: localModelsEn.library }))
    const activate = screen.getByRole('button', { name: localModelsEn.useInChat })
    expect(activate.hasAttribute('disabled')).toBe(false)
    fireEvent.click(activate)
    await waitFor(() => { expect(request).toHaveBeenCalledWith('/activate', { engine: 'llamacpp', model: model.id }) })
    await waitFor(() => { expect(screen.getByRole('status').textContent).toBe(localModelsEn.chatReady) })
  })
  it('downloads an exact verified variant from a marketplace entry', async () => {
    const files: LocalFiles = { repo: 'nvidia/NVIDIA-Nemotron-3.5-Bolt-E4B-4GB', revision: 'b'.repeat(40), files: [{ file: 'Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf', size: 6180446208, sha256: 'a'.repeat(64), format: 'GGUF', quantization: 'Q4_K_M' }] }
    const request = fixture(snapshot, undefined, files)
    fireEvent.click(screen.getByRole('tab', { name: localModelsEn.marketplace }))
    fireEvent.click(screen.getAllByRole('button', { name: localModelsEn.variants })[0]!)
    fireEvent.click(screen.getByRole('button', { name: localModelsEn.download }))
    await waitFor(() => { expect(request).toHaveBeenCalledWith('/download', { repo: files.repo, revision: files.revision, file: files.files[0]!.file, sha256: files.files[0]!.sha256, size: files.files[0]!.size }) })
  })
  it('uses a matching downloaded checksum from Marketplace instead of downloading it again', async () => {
    const files: LocalFiles = { repo: 'nvidia/NVIDIA-Nemotron-3.5-Bolt-E4B-4GB', revision: 'b'.repeat(40), files: [{ file: 'Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf', size: 6180446208, sha256: 'a'.repeat(64), format: 'GGUF' }] }
    const model = { id: 'already-downloaded', name: files.files[0]!.file, size: 6180446208, sha256: 'a'.repeat(64), format: 'GGUF' }
    const request = fixture({ ...snapshot, library: [model] }, undefined, files)
    fireEvent.click(screen.getByRole('tab', { name: localModelsEn.marketplace }))
    fireEvent.click(screen.getAllByRole('button', { name: localModelsEn.variants })[0]!)
    expect(screen.queryByRole('button', { name: localModelsEn.download })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: localModelsEn.useInChat }))
    await waitFor(() => { expect(request).toHaveBeenCalledWith('/activate', { engine: 'llamacpp', model: model.id }) })
  })
  it('shows cancellable llama.cpp installation progress', async () => {
    const request = fixture({ ...snapshot, engines: [{ id: 'llamacpp', name: 'llama.cpp', installed: false, available: false, models: [], installUrl: 'https://github.com/ggml-org/llama.cpp/releases', installation: { status: 'installing', receivedBytes: 512, totalBytes: 1024 } }] })
    const progress = screen.getByRole('progressbar') as HTMLProgressElement
    expect(progress.value).toBe(512)
    expect(progress.max).toBe(1024)
    expect(screen.getByRole('button', { name: localModelsEn.installEngine }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: localModelsEn.cancelInstall }))
    await waitFor(() => { expect(request).toHaveBeenCalledWith('/engine/install/cancel', { engine: 'llamacpp' }) })
  })
  it('keeps preparation progress and cancellation visible from Library and reports a failed activation', async () => {
    let rejectActivation: (reason: Error) => void = () => {}
    const model = { id: 'nemotron', name: 'nemotron.gguf', size: 6180446208, format: 'GGUF' }
    const data: LocalSnapshot = { ...snapshot, library: [model], engines: [{ id: 'llamacpp', name: 'llama.cpp', installed: false, available: false, models: [], installUrl: 'https://github.com/ggml-org/llama.cpp/releases', installation: { status: 'installing', receivedBytes: 512, totalBytes: 1024 } }] }
    const request = fixture(data, undefined, undefined, async (path) => {
      if (path === '/activate') return new Promise((_resolve, reject) => { rejectActivation = reject })
      rejectActivation(new Error('Installation cancelled'))
      return { cancelled: true }
    })
    fireEvent.click(screen.getByRole('tab', { name: localModelsEn.library }))
    fireEvent.click(screen.getByRole('button', { name: localModelsEn.useInChat }))
    expect(screen.getByRole('status').textContent).toBe(localModelsEn.preparingChat)
    expect((screen.getByRole('progressbar') as HTMLProgressElement).value).toBe(512)
    fireEvent.click(screen.getByRole('button', { name: localModelsEn.cancelInstall }))
    await waitFor(() => { expect(request).toHaveBeenCalledWith('/engine/install/cancel', { engine: 'llamacpp' }) })
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('Installation cancelled') })
    expect(screen.queryByText(localModelsEn.chatReady)).toBeNull()
  })
  it('shows a small registered file in MiB without treating its format as an engine', () => {
    fixture({ ...snapshot, library: [{ id: 'tiny', name: 'tiny.gguf', size: 1185376, format: 'GGUF', engine: 'gguf' }] })
    fireEvent.click(screen.getByRole('tab', { name: localModelsEn.library }))
    const row = screen.getByText('tiny').closest('tr')
    expect(row?.textContent).toContain('1.1 MiB')
    expect(row?.querySelectorAll('td')[2]?.textContent).toBe('—')
  })
  it('uses same-origin authenticated JSON requests and preserves server errors', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ error: 'invalid path' }), { status: 400 }))
    vi.stubGlobal('fetch', fetcher)
    await expect(localRequest('/settings', { modelsRoot: 'relative' })).rejects.toThrow('invalid path')
    expect(fetcher).toHaveBeenCalledWith('/api/alaira/local-models/settings', expect.objectContaining({ credentials: 'same-origin', method: 'POST', body: JSON.stringify({ modelsRoot: 'relative' }) }))
  })
})
