// @vitest-environment jsdom
/** Explicit chat controls follow engine observations and isolate session blockers. */
import { cleanup, fireEvent, render, screen, act } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { Context } from '@deepseek-ai/cordis'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ResourceSnapshot } from '@deepseek-ai/dsh-client-resources/client'
import { ComposerBlockRegistry } from '../../ui-conversation/src/client/input/blocks.ts'
import { LocalChatController, isLocalChatState } from '../src/client/local-chat-controller.ts'
import type { LocalChatState } from '../src/client/local-chat-controller.ts'
import { LocalChatControls } from '../src/client/LocalChatControls.tsx'
import { localModelsEn } from '../src/client/local-models-copy.ts'

const sessionId = 'chat-a' as SessionId
const ready: LocalChatState = { sessionId, provider: 'alaira-llamacpp', model: 'a', supported: true, state: 'ready', canSend: true, preferences: { autoLoadOnChatOpen: false, maxResidentModels: 1 } }
afterEach(cleanup)

function fixture() {
  const directory = createSnapshotStore<ModelDirectoryState>({ current: { provider: ready.provider, model: 'a' }, pending: null, status: 'ready', error: null, groups: [], failures: [], routable: true })
  const sources: ReturnType<typeof createSnapshotStore<ResourceSnapshot<unknown>>>[] = []
  const metricsSources: ReturnType<typeof createSnapshotStore<ResourceSnapshot<unknown>>>[] = []
  const resources: Context['resources'] = {
    register: () => () => {}, pin: () => {},
    source: (address) => { const value = createSnapshotStore<ResourceSnapshot<unknown>>({ status: 'loading', value: undefined, failure: undefined }); (address.startsWith('dsh-resource://alaira-metrics/') ? metricsSources : sources).push(value); return value },
  }
  const blocks = new ComposerBlockRegistry()
  const request = vi.fn(async (_path: string, _body: object): Promise<unknown> => ({}))
  const subject = new LocalChatController(sessionId, directory, resources, blocks, key => localModelsEn[key], request)
  const unmount = render(<LocalChatControls controller={subject} t={key => localModelsEn[key]} />).unmount
  const emit = (value: LocalChatState) => { act(() => { sources.at(-1)!.set({ status: 'live', value, failure: undefined }) }) }
  return { subject, blocks, request, directory, sources, metricsSources, emit, unmount, close: () => { unmount(); subject.dispose() } }
}

it('keeps local sending blocked until the engine actually reports ready, then exposes Unload', async () => {
  const test = fixture()
  expect((screen.getByRole('button', { name: localModelsEn.chatLoad }) as HTMLButtonElement).disabled).toBe(true)
  expect(test.blocks.storeFor(sessionId).getSnapshot()?.reason).toBe(localModelsEn.chatLoadRequired)
  test.emit({ ...ready, state: 'unloaded', canSend: false })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: localModelsEn.chatLoad })) })
  expect(test.request).toHaveBeenCalledWith('/chat/load', { sessionId })
  expect(test.blocks.storeFor(sessionId).getSnapshot()).toBeDefined()
  test.emit(ready)
  expect(screen.getByRole('button', { name: localModelsEn.chatUnload })).toBeTruthy()
  expect(test.blocks.storeFor(sessionId).getSnapshot()).toBeUndefined()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: localModelsEn.chatUnload })) })
  expect(test.request).toHaveBeenLastCalledWith('/chat/unload', { sessionId })
  test.emit({ ...ready, state: 'unloaded', canSend: false })
  expect(screen.getByRole('button', { name: localModelsEn.chatLoad })).toBeTruthy()
  expect(test.blocks.storeFor(sessionId).getSnapshot()).toBeDefined()
  test.close()
})

it('shows a sleeping model as loaded and idle, leaves sending and Unload available', () => {
  const test = fixture()
  test.emit({ ...ready, state: 'sleeping' })
  expect(screen.getByRole('status', { name: localModelsEn.chatIdle })).toBeTruthy()
  expect((screen.getByRole('button', { name: localModelsEn.chatUnload }) as HTMLButtonElement).disabled).toBe(false)
  expect(test.blocks.storeFor(sessionId).getSnapshot()).toBeUndefined()
  test.emit(ready)
  expect(screen.queryByRole('status', { name: localModelsEn.chatIdle })).toBeNull()
  test.close()
})

it('shows generation and observed rate only for the selected local model', () => {
  const test = fixture()
  test.emit(ready)
  const emitMetrics = (model: string, status: string) => act(() => {
    test.metricsSources.at(-1)!.set({ status: 'live', value: {
      sessionId, provider: ready.provider, model,
      request: { status, nativeTiming: { tokensPerSecond: 12.5 } },
    }, failure: undefined })
  })
  emitMetrics('another-model', 'running')
  expect(screen.queryByText('12.5 tok/s')).toBeNull()
  emitMetrics('a', 'running')
  expect(screen.getByRole('status', { name: localModelsEn.chatGenerating })).toBeTruthy()
  expect(screen.getByText('12.5 tok/s')).toBeTruthy()
  emitMetrics('a', 'finished')
  expect(screen.queryByText('12.5 tok/s')).toBeNull()
  test.close()
})

it('does not reuse ready state from another selected model or overwrite independent blockers', () => {
  const test = fixture()
  test.emit(ready)
  test.blocks.set(sessionId, { reason: 'Other plugin needs attention' }, 'other')
  act(() => { test.directory.set({ ...test.directory.getSnapshot(), current: { provider: ready.provider, model: 'b' } }) })
  test.emit(ready)
  expect((screen.getByRole('button', { name: localModelsEn.chatLoad }) as HTMLButtonElement).disabled).toBe(true)
  test.emit({ ...ready, model: 'b' })
  expect(test.blocks.storeFor(sessionId).getSnapshot()?.reason).toBe('Other plugin needs attention')
  test.close()
  expect(test.blocks.storeFor(sessionId).getSnapshot()?.reason).toBe('Other plugin needs attention')
})

it('discards stale in-flight action results across rapid model switches', async () => {
  const test = fixture()
  test.emit({ ...ready, state: 'unloaded', canSend: false })
  let reject!: (reason: Error) => void
  test.request.mockImplementationOnce(() => new Promise((_resolve, failed) => { reject = failed }))
  let pending!: Promise<void>
  act(() => { pending = test.subject.mutate('load') })
  act(() => { test.directory.set({ ...test.directory.getSnapshot(), current: { provider: ready.provider, model: 'b' } }) })
  test.emit({ ...ready, model: 'b' })
  await act(async () => { reject(new Error('Old model failed')); await pending })
  expect(screen.queryByText('Old model failed')).toBeNull()
  expect(screen.getByRole('button', { name: localModelsEn.chatUnload })).toBeTruthy()
  test.close()
})

it('keeps failed or unsupported local loads blocked, exposes diagnosis and retry', async () => {
  const test = fixture()
  test.emit({ ...ready, state: 'error', canSend: false, error: 'Not enough memory' })
  expect(screen.getByRole('alert').getAttribute('aria-label')).toBe('Not enough memory')
  expect(screen.getByRole('button', { name: localModelsEn.chatLoad })).toBeTruthy()
  expect(screen.getByText('Not enough memory')).toBeTruthy()
  expect(test.blocks.storeFor(sessionId).getSnapshot()).toBeDefined()
  test.request.mockRejectedValueOnce(new Error('Not enough memory'))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: localModelsEn.chatLoad })) })
  expect(test.blocks.storeFor(sessionId).getSnapshot()).toBeDefined()
  test.emit({ ...ready, supported: false, state: 'error', canSend: false, error: 'Unsupported engine' })
  expect((screen.getByRole('button', { name: localModelsEn.chatLoad }) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.queryByRole('button', { name: localModelsEn.chatUnload })).toBeNull()
  test.close()
})

it('asks for an engine when the directory is ready and no model is selected', () => {
  const test = fixture()
  act(() => { test.directory.set({ ...test.directory.getSnapshot(), current: null, pending: null, status: 'idle' }) })
  expect(test.blocks.storeFor(sessionId).getSnapshot()?.reason).toBe(localModelsEn.chatChecking)
  act(() => { test.directory.set({ ...test.directory.getSnapshot(), current: null, pending: null, status: 'ready' }) })
  expect(test.blocks.storeFor(sessionId).getSnapshot()?.reason).toBe(localModelsEn.chatNoLocalModel)
  test.close()
})

it('offers cleanup after a native error without treating the model as ready', async () => {
  const test = fixture()
  test.emit({ ...ready, state: 'error', canSend: false, error: 'Native cleanup is unconfirmed' })
  expect(screen.getByLabelText(localModelsEn.failed).parentElement?.hasAttribute('open')).toBe(false)
  fireEvent.click(screen.getByLabelText(localModelsEn.failed))
  let settle!: (value: unknown) => void
  test.request.mockImplementationOnce(() => new Promise((resolve) => { settle = resolve }))
  const unload = screen.getByRole('button', { name: localModelsEn.chatUnload }) as HTMLButtonElement
  fireEvent.click(unload)
  expect(test.request).toHaveBeenCalledWith('/chat/unload', { sessionId })
  expect((screen.getByRole('button', { name: localModelsEn.chatLoad }) as HTMLButtonElement).disabled).toBe(true)
  expect(test.blocks.storeFor(sessionId).getSnapshot()).toBeDefined()
  await act(async () => { settle({}); await Promise.resolve() })
  test.emit({ ...ready, state: 'unloaded', canSend: false })
  expect(screen.queryByRole('button', { name: localModelsEn.chatUnload })).toBeNull()
  expect(screen.getByRole('button', { name: localModelsEn.chatLoad })).toBeTruthy()
  expect(test.blocks.storeFor(sessionId).getSnapshot()).toBeDefined()
  test.close()
})

it('retries a failed load from the error menu', async () => {
  const test = fixture()
  test.emit({ ...ready, state: 'error', canSend: false, error: 'Model failed to load' })
  fireEvent.click(screen.getByLabelText(localModelsEn.failed))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: localModelsEn.retry })) })
  expect(test.request).toHaveBeenCalledWith('/chat/load', { sessionId })
  test.close()
})

it('leaves cloud routes untouched and releases observation when the controls unmount', () => {
  const test = fixture()
  act(() => { test.directory.set({ ...test.directory.getSnapshot(), current: { provider: 'remote', model: 'cloud' } }) })
  expect(screen.queryByRole('button', { name: localModelsEn.chatLoad })).toBeNull()
  expect(test.blocks.storeFor(sessionId).getSnapshot()).toBeUndefined()
  test.close()
})

it('rejects malformed admission responses instead of trusting a truthy canSend field', () => {
  expect(isLocalChatState(ready)).toBe(true)
  expect(isLocalChatState({ ...ready, canSend: 'yes' })).toBe(false)
  expect(isLocalChatState({ ...ready, state: 'imagined' })).toBe(false)
  expect(isLocalChatState({ ...ready, state: 'unloaded', canSend: true })).toBe(false)
  expect(isLocalChatState({ ...ready, supported: false, canSend: true })).toBe(false)
  expect(isLocalChatState({ ...ready, state: { toString: () => 'ready' } })).toBe(false)
  expect(isLocalChatState({ ...ready, preferences: { autoLoadOnChatOpen: false, maxResidentModels: 10 } })).toBe(false)
})

it('does not restart background polling when a load finishes after leaving the chat', async () => {
  const test = fixture()
  test.emit({ ...ready, state: 'unloaded', canSend: false })
  let settle!: () => void
  test.request.mockImplementationOnce(() => new Promise((resolve) => { settle = () => resolve({}) }))
  let pending!: Promise<void>
  act(() => { pending = test.subject.mutate('load') })
  const count = test.sources.length
  test.unmount()
  await act(async () => { settle(); await pending })
  expect(test.sources).toHaveLength(count)
  test.subject.dispose()
})
