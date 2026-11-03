/** Native-state fixtures exercise chat memory policy; real GPU release is measured separately. */
import { mkdtemp, readFile, readdir, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import { LlamaCppAdapter } from '../src/llama-adapter.ts'
import type { LlamaCppEndpoint, LlamaCppLifecycle, LlamaCppModel } from '../src/llama-engine.ts'
import { LlamaCppPool } from '../src/llama-pool.ts'
import { ChatResidency } from '../src/chat-residency.ts'
import { LocalEngineRegistry } from '../src/engine-registry.ts'
import { llamaEngine } from '../src/llama-driver.ts'

const cleanups: (() => Promise<void>)[] = []
vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>()
  return { ...original, rename: vi.fn(original.rename) }
})
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close() })
const records = ['a', 'b', 'broken'].map(id => ({ id, name: `${id}.gguf`, path: `C:/models/${id}.gguf` }))

class NativeFixture {
  current: LlamaCppEndpoint | undefined
  sleeping = false
  beforeLoad: ((model: LlamaCppModel) => Promise<void>) | undefined
  probeFailure = false
  constructor(readonly events: string[], readonly index: number) {}
  async startModel(model: LlamaCppModel) {
    this.events.push(`load:${model.id}`)
    await this.beforeLoad?.(model)
    if (model.id === 'broken') throw new Error('Native allocation failed')
    this.sleeping = false
    return this.current = { model: model.id, baseURL: 'http://127.0.0.1:1234/v1', apiKey: 'fixture-private' }
  }
  async stop(): Promise<{ ok: true }> { if (this.current) this.events.push(`exit:${this.current.model}`); this.current = undefined; this.sleeping = false; return { ok: true } }
  async status(): Promise<Awaited<ReturnType<LlamaCppLifecycle['status']>>> {
    return { contextWindowSource: 'native', id: 'llamacpp', name: 'llama.cpp', installed: true, available: true, pending: false, ownedProcess: Boolean(this.current), installation: { status: 'idle', receivedBytes: 0, totalBytes: 0 }, models: [], loadedModel: this.sleeping ? null : this.current?.model ?? null, residency: this.probeFailure ? 'error' : this.current ? this.sleeping ? 'sleeping' : 'ready' : 'unloaded', idleSeconds: 300, promptCacheMiB: 256, loadMs: 1, device: 'Vulkan1', deviceName: 'NVIDIA GeForce RTX 2050', offloadedLayers: 1, backend: 'auto', autoFit: true, contextWindow: 16384, installUrl: 'https://github.com/ggml-org/llama.cpp/releases', capabilities: { activation: true, ggufImport: true }, ...(this.probeFailure ? { error: 'Native status unreachable' } : {}) }
  }
  async install(): Promise<{ installed: true; version: string }> { return { installed: true, version: 'fixture' } }
  async cancelInstall() { return { cancelled: false, committed: true } }
  async dispose() { await this.stop() }
}

function enginesFor(pool:LlamaCppPool,adapter:LlamaCppAdapter):LocalEngineRegistry{
  const engines=new LocalEngineRegistry(adapter)
  engines.register(llamaEngine(pool,adapter))
  return engines
}

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), 'alaira-chat-residency-'))
  const events: string[] = []
  const natives: NativeFixture[] = []
  const pool = new LlamaCppPool(() => { const native = new NativeFixture(events, natives.length); natives.push(native); return native })
  const adapter = new LlamaCppAdapter(() => records, async (id) => { const model = records.find(entry => entry.id === id); if (!model) throw new Error('Unknown model'); return model }, pool, { contextWindow: 16384, maxTokens: 512, temperature: 1, topP: .95 })
  const selections = new Map([['chat-a', { provider: 'alaira-llamacpp', model: 'a' }], ['chat-b', { provider: 'alaira-llamacpp', model: 'b' }], ['chat-broken', { provider: 'alaira-llamacpp', model: 'broken' }]])
  const path = join(directory, 'chat-settings.v1.json')
  const selection = async (id: string) => { const selected = selections.get(id); if (!selected) throw new Error('Unknown chat'); return selected }
  const engines=enginesFor(pool,adapter)
  const subject = new ChatResidency(path, engines, selection, { autoLoadOnChatOpen: false, maxResidentModels: 1 }, async () => {})
  await subject.init()
  cleanups.push(async () => { await adapter.dispose(); await pool.dispose(); await rm(directory, { recursive: true, force: true }) })
  return { subject, pool, adapter, engines, events, natives, selections, path, directory }
}

it('requires Load on a cold chat and retains selection after Unload', async () => {
  const { subject, events } = await setup()
  await subject.opened('chat-a')
  expect(events).toEqual([])
  expect(await subject.state('chat-a')).toMatchObject({ state: 'unloaded', canSend: false, model: 'a' })
  expect(await subject.load('chat-a')).toMatchObject({ state: 'ready', canSend: true })
  expect(await subject.unload('chat-a')).toMatchObject({ state: 'unloaded', canSend: false, model: 'a' })
  expect(events).toEqual(['load:a', 'exit:a'])
})

it('does not present unknown native residency as a successful unload', async () => {
  const { subject, pool } = await setup()
  const native = await pool.status()
  vi.spyOn(pool, 'modelStatus').mockResolvedValue({ ...native, residency: 'unknown' })
  expect(await subject.state('chat-a')).toMatchObject({ state: 'error', canSend: false })
})

it('keeps a failed load attached to its provider when another engine uses the same alias',async()=>{
  const { subject,engines,selections }=await setup()
  engines.register({
    provider:'alternate',state:async()=>({ state:'unloaded' }),load:async()=>{},unload:async()=>{},residents:async()=>[],
  })
  selections.set('alternate-chat',{ provider:'alternate',model:'broken' })
  await expect(subject.load('chat-broken')).rejects.toThrow('Native allocation failed')
  expect(await subject.state('alternate-chat')).toMatchObject({ state:'unloaded',canSend:false })
  expect((await subject.state('alternate-chat')).error).toBeUndefined()
})

it('waits for the previous process exit before another chat loads its different model', async () => {
  const { subject, events } = await setup()
  await subject.load('chat-a')
  await subject.opened('chat-b')
  expect(events).toEqual(['load:a', 'exit:a', 'load:b'])
  expect(await subject.state('chat-a')).toMatchObject({ state: 'unloaded', canSend: false })
  expect(await subject.state('chat-b')).toMatchObject({ state: 'ready', canSend: true })
})

it('keeps the final selected model during rapid chat changes', async () => {
  const { subject, pool } = await setup()
  await subject.load('chat-a')
  await Promise.all([subject.opened('chat-b'), subject.opened('chat-a'), subject.opened('chat-b')])
  expect(pool.residentModels).toEqual(['b'])
  expect(await subject.state('chat-b')).toMatchObject({ state: 'ready', canSend: true })
})

it('leaves no previous resident after a replacement load fails and allows retry or return', async () => {
  const { subject, pool, events } = await setup()
  await subject.load('chat-a')
  await expect(subject.load('chat-broken')).rejects.toThrow('allocation failed')
  expect(pool.residentModels).toEqual([])
  expect(await subject.state('chat-broken')).toMatchObject({ state: 'error', canSend: false, error: 'Native allocation failed' })
  expect(events).toEqual(['load:a', 'exit:a', 'load:broken'])
  expect(await subject.load('chat-a')).toMatchObject({ state: 'ready', canSend: true })
})

it('admits native sleep for automatic wake but rejects unloaded messages at the executor', async () => {
  const { subject, natives, pool } = await setup()
  const request = { provider: 'alaira-llamacpp', model: 'a', sessionId: SessionId('chat-a'), messages: [] }
  await expect(subject.admit(request)).rejects.toThrow('Press Load')
  await subject.load('chat-a')
  natives[0]!.sleeping = true
  expect(await subject.state('chat-a')).toMatchObject({ state: 'sleeping', canSend: true })
  await expect(subject.admit(request)).resolves.toBeUndefined()
  await pool.startModel(records[0]!)
  expect(await subject.state('chat-a')).toMatchObject({ state: 'ready', canSend: true })
  await subject.unload('chat-a')
  await expect(subject.admit(request)).rejects.toThrow('Press Load')
})

it('persists automatic loading and a real two-process capacity then unloads excess capacity', async () => {
  const { subject, pool, path } = await setup()
  await subject.configure({ autoLoadOnChatOpen: true, maxResidentModels: 2 })
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ autoLoadOnChatOpen: true, maxResidentModels: 2 })
  await subject.opened('chat-a'); await subject.opened('chat-b')
  expect(pool.residentModels).toEqual(['a', 'b'])
  await subject.configure({ autoLoadOnChatOpen: false, maxResidentModels: 1 })
  expect(pool.residentModels).toEqual(['a'])
  await expect(subject.configure({ autoLoadOnChatOpen: false, maxResidentModels: 3 })).rejects.toThrow('preferences')
})

it('keeps cloud admission unchanged and reports unsupported persistent local engines honestly', async () => {
  const { subject, selections } = await setup()
  selections.set('cloud', { provider: 'deepseek', model: 'remote' })
  selections.set('qvac', { provider: 'alaira-qvac', model: 'a' })
  expect(await subject.state('cloud')).toMatchObject({ supported: false, canSend: true })
  expect(await subject.state('qvac')).toMatchObject({ supported: false, canSend: false })
})

it('retains the captured chat model when another chat changes the global default', async () => {
  const { pool, adapter, path } = await setup()
  let defaultModel = 'a'
  const durable = new Map<string, { provider: string; model: string }>()
  const selected = async (id: string) => durable.get(id) ?? { provider: 'alaira-llamacpp', model: defaultModel }
  const remember = async (id: string, value: { provider: string; model: string }) => { if (!durable.has(id)) durable.set(id, value) }
  const subject = new ChatResidency(path, enginesFor(pool,adapter), selected, { autoLoadOnChatOpen: false, maxResidentModels: 1 }, remember)
  await subject.init(); await subject.load('blank')
  defaultModel = 'b'
  expect(await subject.state('blank')).toMatchObject({ model: 'a', canSend: true })
  await subject.unload('blank')
  expect(await subject.state('blank')).toMatchObject({ model: 'a', canSend: false })
})

it('keeps a sleeping selected model idle when opening its chat with automatic loading disabled', async () => {
  const { subject, natives, events } = await setup()
  await subject.load('chat-a')
  natives[0]!.sleeping = true
  await subject.opened('chat-a')
  expect(await subject.state('chat-a')).toMatchObject({ state: 'sleeping', canSend: true })
  expect(events).toEqual(['load:a'])
})

it('rolls back capacity and removes its temporary file when preference publication fails', async () => {
  const { subject, pool, directory } = await setup()
  vi.mocked(rename).mockRejectedValueOnce(new Error('Settings disk failure'))
  await expect(subject.configure({ autoLoadOnChatOpen: true, maxResidentModels: 2 })).rejects.toThrow('Settings disk failure')
  expect(subject.settings).toEqual({ autoLoadOnChatOpen: false, maxResidentModels: 1 })
  expect((await pool.status()).maxResidentModels).toBe(1)
  expect(await readdir(directory)).toEqual([])
})

it('does not report ready when the native process is alive but its state cannot be read', async () => {
  const { subject, natives } = await setup()
  await subject.load('chat-a')
  natives[0]!.probeFailure = true
  expect(await subject.state('chat-a')).toMatchObject({ state: 'error', canSend: false, error: 'Native status unreachable' })
  natives[0]!.probeFailure = false
  expect(await subject.state('chat-a')).toMatchObject({ state: 'ready', canSend: true })
})

it('ignores a slow old chat lookup after a newer chat has opened', async () => {
  const { pool, adapter, selections, path } = await setup()
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const subject = new ChatResidency(path, enginesFor(pool,adapter), async (id) => { if (id === 'chat-b') await gate; return selections.get(id)! }, { autoLoadOnChatOpen: false, maxResidentModels: 1 }, async () => {})
  await subject.init(); await subject.load('chat-a')
  const old = subject.opened('chat-b')
  await subject.opened('chat-a')
  release(); await old
  expect(pool.residentModels).toEqual(['a'])
})

it('honors Load then Unload then Load while the first native load is still running', async () => {
  const { subject, natives, events, pool } = await setup()
  let release!: () => void
  let started!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const began = new Promise<void>((resolve) => { started = resolve })
  let first = true
  natives[0]!.beforeLoad = async () => { if (first) { first = false; started(); await gate } }
  const initial = subject.load('chat-a')
  await began
  const unload = subject.unload('chat-a')
  await Promise.resolve()
  const latest = subject.load('chat-a')
  release()
  await Promise.all([initial, unload, latest])
  expect(events).toEqual(['load:a', 'exit:a', 'load:a'])
  expect(pool.residentModels).toEqual(['a'])
  expect(await subject.state('chat-a')).toMatchObject({ state: 'ready', canSend: true })
})

it('ignores an older slow Unload after a newer explicit Load', async () => {
  const { pool, adapter, selections, path } = await setup()
  let release!: () => void
  let began!: () => void
  const entered = new Promise<void>((resolve) => { began = resolve })
  const gate = new Promise<void>((resolve) => { release = resolve })
  let delay = false
  const subject = new ChatResidency(
    path,
    enginesFor(pool,adapter),
    async (id) => {
      if (delay) { delay = false; began(); await gate };
      return selections.get(id)!
    },
    { autoLoadOnChatOpen: false, maxResidentModels: 1 },
    async () => {},
  )
  await subject.init(); await subject.load('chat-a')
  delay = true
  const old = subject.unload('chat-a')
  await entered
  await subject.load('chat-a')
  release(); await old
  expect(await subject.state('chat-a')).toMatchObject({ state: 'ready', canSend: true })
})
