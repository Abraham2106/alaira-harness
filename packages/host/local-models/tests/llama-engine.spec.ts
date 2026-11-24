/** Runtime delivery rejects unverified artifacts and archive entries outside its staging directory. */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import { afterEach, expect, it, vi } from 'vitest'
import { extractLlamaArchive, LlamaCppLifecycle, llamaReleaseAsset, llamaDeviceId, llamaResidency } from '../src/llama-engine.ts'
import { NativeModelOwnership } from '../src/native-ownership.ts'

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
const processes = { spawn: () => { throw new Error('Unexpected native launch in installer fixture') } }
const ownership = { claim: () => { throw new Error('Unexpected GPU claim in CPU fixture') }, assert: () => {}, release: () => {}, quarantine: () => {} }

it.each(['timeout', 'throw', 'observation'] as const)('retains native ownership after stop %s and allows a confirmed retry', async (failure) => {
  const engine = new LlamaCppLifecycle(await root(), options, processes, ownership)
  const endpoint = { baseURL: 'http://127.0.0.1:1/v1', apiKey: 'test-only', model: 'fixture' }
  const handle = {
    terminate: vi.fn(() => { if (failure === 'throw') throw new Error('fixture stop failed') }),
    waitForExit: vi.fn(() => failure === 'observation' ? Promise.reject(new Error('fixture observation failed')) : Promise.resolve(false)),
  }
  Reflect.set(engine, 'owned', { handle, exited: false })
  Reflect.set(engine, 'endpoint', endpoint)
  Reflect.set(engine, 'loadedModel', 'fixture')
  try {
    await expect(engine.stop()).rejects.toThrow(failure === 'throw' ? 'fixture stop failed' : failure === 'observation' ? 'fixture observation failed' : 'Could not stop')
    expect(engine.current).toBe(endpoint)
    expect(Reflect.get(engine, 'loadedModel')).toBe('fixture')
    handle.terminate.mockImplementation(() => {})
    handle.waitForExit.mockResolvedValue(true)
    await expect(engine.stop()).resolves.toEqual({ ok: true })
    expect(engine.current).toBeUndefined()
    expect(Reflect.get(engine, 'owned')).toBeUndefined()
    expect(Reflect.get(engine, 'loadedModel')).toBeUndefined()
    expect(handle.waitForExit).toHaveBeenLastCalledWith(expect.any(AbortSignal))
  } finally { handle.terminate.mockImplementation(() => {}); handle.waitForExit.mockResolvedValue(true); await engine.dispose() }
})

it('does not equate direct process exit with an empty managed range', async () => {
  const engine = new LlamaCppLifecycle(await root(), options, processes, ownership)
  const handle = { terminate: vi.fn(), waitForExit: vi.fn().mockResolvedValue(false) }
  Reflect.set(engine, 'owned', { handle, exited: true })
  const status = await engine.status()
  expect(status).toMatchObject({ ownedProcess: true, residency: 'error', loadedModel: null })
  await expect(engine.stop()).rejects.toThrow('process range')
  expect(Reflect.get(engine, 'owned')).toBeDefined()
  handle.waitForExit.mockResolvedValue(true)
  await engine.dispose()
  expect((await engine.status()).ownedProcess).toBe(false)
})

it('routes native launch and stop through the managed provider with explicit environment tombstones', async () => {
  const done = Promise.withResolvers<{ exitCode: number; signal: null }>()
  const handle = {
    stdin: undefined, stdout: undefined, stderr: undefined, control: undefined, collected: {}, done: done.promise,
    terminate: vi.fn(() => { done.resolve({ exitCode: 0, signal: null }) }),
    waitForExit: vi.fn().mockResolvedValue(true),
  }
  const spawn = vi.fn((_spec: SubprocessSpawnSpec) => handle)
  const engine = new LlamaCppLifecycle(await root(), { ...options, gpuLayers: 0 }, { spawn }, ownership)
  Reflect.set(engine, 'runtime', { executable: 'fixture.exe', version: 'fixture' })
  vi.stubEnv('HF_TOKEN', 'fixture-not-a-real-credential')
  vi.stubEnv('LLAMA_API_KEY', 'fixture-ambient-key')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'fixture' }] })))
  try {
    await engine.startModel({ id: 'fixture', name: 'fixture', path: 'fixture.gguf' })
    const spec = spawn.mock.calls[0]![0]
    expect(spec).toMatchObject({ graceMs: 1000, requireOwnedRange: true, stdio: { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' } })
    expect(spec.argv).toContain('--offline')
    expect(spec.env).toHaveProperty('HF_TOKEN', undefined)
    expect(spec.env?.['LLAMA_API_KEY']).not.toBe('fixture-ambient-key')
    expect(spec.env?.['LLAMA_API_KEY']).toMatch(/^[a-f0-9]{64}$/)
    await engine.stop()
    expect(handle.terminate).toHaveBeenCalledOnce()
    expect(handle.waitForExit).toHaveBeenCalledWith(expect.any(AbortSignal))
    expect(engine.current).toBeUndefined()
  } finally { vi.unstubAllEnvs(); await engine.dispose() }
})

it('quarantines the durable GPU claim when the owned process exits without confirmed stop', async () => {
  const directory = await root(), path = join(directory, 'gpu.sqlite')
  const owner = new NativeModelOwnership(path), other = new NativeModelOwnership(path)
  const done = Promise.withResolvers<{ exitCode: number; signal: null }>()
  const handle = {
    stdin: undefined, stdout: undefined, stderr: undefined, control: undefined, collected: {}, done: done.promise,
    terminate: vi.fn(), waitForExit: vi.fn().mockResolvedValue(true),
  }
  const engine = new LlamaCppLifecycle(directory, { ...options, gpuLayers: 1 }, { spawn: () => handle }, owner)
  Reflect.set(engine, 'runtime', { executable: 'fixture.exe', version: 'fixture' })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'fixture' }] })))
  try {
    const model = { id: 'fixture', name: 'fixture', path: 'fixture.gguf' }
    await engine.startModel(model)
    expect(() => other.claim()).toThrow('Another Harness boot')
    done.resolve({ exitCode: 1, signal: null })
    await vi.waitFor(async () => {
      expect(await engine.status()).toMatchObject({ ownedProcess: true, residency: 'error', error: expect.stringContaining('quarantined') })
    })
    expect(() => other.claim()).toThrow('cleanup is unconfirmed')
    await expect(engine.startModel(model)).rejects.toThrow('quarantined')
  } finally { await engine.dispose(); owner.close(); other.close() }
})

it('keeps the durable GPU claim through an unconfirmed stop and releases after confirmed range exit', async () => {
  const directory = await root(), path = join(directory, 'gpu.sqlite')
  const owner = new NativeModelOwnership(path), other = new NativeModelOwnership(path)
  const done = Promise.withResolvers<{ exitCode: number; signal: null }>()
  const handle = {
    stdin: undefined, stdout: undefined, stderr: undefined, control: undefined, collected: {}, done: done.promise,
    terminate: () => { done.resolve({ exitCode: 0, signal: null }) },
    waitForExit: vi.fn().mockResolvedValue(false),
  }
  const engine = new LlamaCppLifecycle(directory, { ...options, gpuLayers: 1 }, { spawn: () => handle }, owner)
  Reflect.set(engine, 'runtime', { executable: 'fixture.exe', version: 'fixture' })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'fixture' }] })))
  try {
    const model = { id: 'fixture', name: 'fixture', path: 'fixture.gguf' }
    await engine.startModel(model)
    expect(() => other.claim()).toThrow('Another Harness boot')
    await expect(engine.stop()).rejects.toThrow('process range')
    expect(() => other.claim()).toThrow('cleanup is unconfirmed')
    expect(await engine.status()).toMatchObject({ ownedProcess: true, residency: 'error', error: expect.stringContaining('quarantined') })
    await expect(engine.startModel(model)).rejects.toThrow('quarantined')
    handle.waitForExit.mockResolvedValue(true)
    await engine.stop()
    const next = other.claim()
    expect(next.epoch).toBe(2)
    other.release(next)
  } finally { handle.waitForExit.mockResolvedValue(true); await engine.dispose(); owner.close(); other.close() }
})

it('retains startup intent when the provider throws without returning an observable range', async () => {
  const directory = await root(), path = join(directory, 'gpu.sqlite')
  const owner = new NativeModelOwnership(path), other = new NativeModelOwnership(path)
  const engine = new LlamaCppLifecycle(directory, { ...options, gpuLayers: 1 }, {
    spawn: () => { throw new Error('fixture provider failed before returning ownership') },
  }, owner)
  Reflect.set(engine, 'runtime', { executable: 'fixture.exe', version: 'fixture' })
  try {
    await expect(engine.startModel({ id: 'fixture', name: 'fixture', path: 'fixture.gguf' })).rejects.toThrow('provider failed')
    expect(() => other.claim()).toThrow('cleanup is unconfirmed')
    await expect(engine.stop()).rejects.toThrow('reconciliation is required')
    await expect(engine.dispose()).rejects.toThrow('reconciliation is required')
  } finally { owner.close(); other.close() }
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
  const engine = new LlamaCppLifecycle(await root(), options, processes, ownership)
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
  const engine = new LlamaCppLifecycle(directory, options, processes, ownership)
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
  const engine = new LlamaCppLifecycle(directory, options, processes, ownership)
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
