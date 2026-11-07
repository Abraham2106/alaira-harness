/** Runtime delivery rejects unverified artifacts and archive entries outside its staging directory. */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdtemp, mkdir, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, expect, it, vi } from 'vitest'
import { extractLlamaArchive, LlamaCppLifecycle, llamaReleaseAsset, llamaDeviceId, llamaResidency } from '../src/llama-engine.ts'

const roots: string[] = []

it('uses native per-slot context instead of requested or training context', () => {
  expect(llamaResidency({ is_sleeping: false, default_generation_settings: { n_ctx: 8192 }, n_ctx_train: 65536 }, 65536))
    .toEqual({ sleeping: false, contextWindow: 8192 })
  expect(llamaResidency({ is_sleeping: true, default_generation_settings: { n_ctx: 8192 } }, 65536).sleeping).toBe(true)
  for (const context of [undefined, '65536', 0, 256.5, NaN, 131072]) {
    expect(() => llamaResidency({ is_sleeping: false, default_generation_settings: { n_ctx: context } }, 65536))
      .toThrow('applied context')
  }
})
const execute = promisify(execFile)
const options = { contextWindow: 2048, gpuLayers: -1, startupTimeoutMs: 180000, idleSeconds: 300, promptCacheMiB: 256, device: 'auto' }
const url = 'https://github.com/ggml-org/llama.cpp/releases/download/b123/llama-b123-bin-win-vulkan-x64.zip'

it.each(['timeout', 'throw'] as const)('retains native ownership after stop %s and allows a confirmed retry', async (failure) => {
  const engine = new LlamaCppLifecycle(await root(), options)
  const endpoint = { baseURL: 'http://127.0.0.1:1/v1', apiKey: 'test-only', model: 'fixture' }
  const child = Object.assign(new EventEmitter(), {
    pid: 123, exitCode: null as number | null, signalCode: null,
    kill: vi.fn(() => { if (failure === 'throw') throw new Error('fixture stop failed'); return true }),
  })
  Reflect.set(engine, 'owned', child)
  Reflect.set(engine, 'endpoint', endpoint)
  Reflect.set(engine, 'loadedModel', 'fixture')
  vi.useFakeTimers()
  try {
    const rejection = expect(engine.stop()).rejects.toThrow(failure === 'throw' ? 'fixture stop failed' : 'Could not stop')
    await vi.advanceTimersByTimeAsync(5000)
    await rejection
    expect(engine.current).toBe(endpoint)
    expect(Reflect.get(engine, 'loadedModel')).toBe('fixture')
    expect(child.listenerCount('exit')).toBe(0)
    child.kill.mockImplementation(() => { child.exitCode = 0; child.emit('exit', 0); return true })
    await expect(engine.stop()).resolves.toEqual({ ok: true })
    expect(engine.current).toBeUndefined()
    expect(Reflect.get(engine, 'owned')).toBeUndefined()
    expect(Reflect.get(engine, 'loadedModel')).toBeUndefined()
    expect(child.listenerCount('exit')).toBe(0)
  } finally { vi.useRealTimers(); await engine.dispose() }
})

it('selects the named NVIDIA GPU even when the integrated GPU is listed first', () => {
  const inventory = 'Available devices:\n  Vulkan0: AMD Radeon(TM) Graphics (8042 MiB, 7639 MiB free)\n  Vulkan1: NVIDIA GeForce RTX 2050 (3962 MiB, 3367 MiB free)\n'
  expect(llamaDeviceId(inventory, 'NVIDIA GeForce RTX 2050')).toBe('Vulkan1')
  expect(llamaDeviceId(inventory.replace('Vulkan1:', 'Vulkan3:'), 'NVIDIA GeForce RTX 2050')).toBe('Vulkan3')
  expect(() => llamaDeviceId(inventory, 'Missing GPU')).toThrow('unavailable')
  expect(() => llamaDeviceId(inventory + inventory, 'NVIDIA GeForce RTX 2050')).toThrow('ambiguous')
})
function releases(digest = 'a'.repeat(64), size = 10) { return [{ tag_name: 'b123', draft: false, assets: [{ name: 'llama-b123-bin-win-vulkan-x64.zip', browser_download_url: url, digest: `sha256:${digest}`, size }] }] }
async function root() { const value = await mkdtemp(join(tmpdir(), 'alaira-llama-test-')); roots.push(value); return value }
afterEach(async () => { vi.unstubAllGlobals(); for (const path of roots.splice(0)) await rm(path, { recursive: true, force: true }) })

it('requires an official version-bound artifact URL and a published digest', () => {
  expect(llamaReleaseAsset(releases())).toMatchObject({ version: 'b123', sha256: 'a'.repeat(64), url })
  const metadata = releases()
  metadata[0]!.assets[0]!.browser_download_url = 'https://evil.test/runtime.zip'
  expect(() => llamaReleaseAsset(metadata)).toThrow('SHA-256')
  metadata[0]!.assets[0]!.browser_download_url = url
  metadata[0]!.assets[0]!.digest = ''
  expect(() => llamaReleaseAsset(metadata)).toThrow('SHA-256')
  expect(() => llamaReleaseAsset([{ tag_name: 'v0.7.0', assets: [] }])).toThrow('No verified')
})

it('rejects an oversized or mismatched release asset before downloading it', () => {
  expect(() => llamaReleaseAsset(releases('a'.repeat(64), 1024 ** 3))).toThrow('size')
  const metadata = releases()
  metadata[0]!.assets[0]!.name = 'llama-b124-bin-win-vulkan-x64.zip'
  expect(() => llamaReleaseAsset(metadata)).toThrow('No verified')
})

it('reports a missing runtime without claiming an active process or leaking a server capability', async () => {
  const engine = new LlamaCppLifecycle(await root(), options)
  const status = await engine.status()
  expect(status).toMatchObject({ installed: false, ownedProcess: false, loadedModel: null, autoFit: true, contextWindow: 2048 })
  expect(status).not.toHaveProperty('apiKey')
  expect(status).not.toHaveProperty('baseURL')
  expect(engine.current).toBeUndefined()
  await engine.dispose()
  await expect(engine.install()).rejects.toThrow('shutting down')
})

it.skipIf(process.platform !== 'win32' || process.arch !== 'x64')('rejects corrupt downloads without extracting or committing a runtime', async () => {
  const directory = await root()
  const payload = new TextEncoder().encode('bad zip')
  const artifact = new Response(payload)
  Object.defineProperty(artifact, 'url', { value: url })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(releases('a'.repeat(64), payload.length))).mockResolvedValueOnce(artifact))
  const engine = new LlamaCppLifecycle(directory, options)
  await expect(engine.install()).rejects.toThrow('verification failed')
  expect((await engine.status()).installation.status).toBe('failed')
  expect(await readdir(directory)).toEqual([])
  await engine.dispose()
})

it.skipIf(process.platform !== 'win32' || process.arch !== 'x64')('joins concurrent installs and waits for cancellation cleanup', async () => {
  const directory = await root()
  const calls = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_accept, reject) => {
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true })
  }))
  vi.stubGlobal('fetch', calls)
  const engine = new LlamaCppLifecycle(directory, options)
  const first = engine.install()
  const second = engine.install()
  const result = Promise.allSettled([first, second])
  await vi.waitFor(() => expect(calls).toHaveBeenCalledTimes(1))
  expect(await engine.cancelInstall()).toEqual({ cancelled: true, committed: false })
  expect((await result).every(item => item.status === 'rejected')).toBe(true)
  expect((await engine.status()).installation.status).toBe('cancelled')
  expect(await readdir(directory)).toEqual([])
  await engine.dispose()
})

async function archive(directory: string, names: string[]) {
  const target = join(directory, 'fixture.zip')
  const powershell = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  await execute(powershell, ['-NoProfile', '-NonInteractive', '-Command', 'Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip = [IO.Compression.ZipFile]::Open($env:TEST_ARCHIVE, \'Create\'); try { foreach ($name in (ConvertFrom-Json $env:TEST_ENTRIES)) { $entry = $zip.CreateEntry($name); $writer = New-Object IO.StreamWriter($entry.Open()); $writer.Write(\'fixture\'); $writer.Dispose() } } finally { $zip.Dispose() }'], { windowsHide: true, env: { ...process.env, TEST_ARCHIVE: target, TEST_ENTRIES: JSON.stringify(names) } })
  return target
}

it.skipIf(process.platform !== 'win32')('extracts nested regular files inside the staging directory', async () => {
  const directory = await root()
  const destination = join(directory, 'extracted')
  await mkdir(destination)
  await extractLlamaArchive(await archive(directory, ['llama-server.exe', 'nested/runtime.dll']), destination, new AbortController().signal)
  expect(await readFile(join(destination, 'nested/runtime.dll'), 'utf8')).toBe('fixture')
  expect(createHash('sha256').update(await readFile(join(destination, 'llama-server.exe'))).digest('hex')).toBe(createHash('sha256').update('fixture').digest('hex'))
})

it.skipIf(process.platform !== 'win32')('validates every path before extracting even an earlier safe entry', async () => {
  const directory = await root()
  const destination = join(directory, 'extracted')
  await mkdir(destination)
  await expect(extractLlamaArchive(await archive(directory, ['safe.dll', '../escape.txt']), destination, new AbortController().signal)).rejects.toThrow('Unsafe archive entry')
  expect(await readdir(destination)).toEqual([])
  expect(await readdir(directory)).not.toContain('escape.txt')
})
