/** Session-scoped model residency, observed from the actual local engine. */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ComposerBlocks } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { LocalModelsKey } from './local-models-copy.ts'
import { localRequest } from './local-models-api.ts'

/** Authoritative engine response for one chat's selected route. */
export interface LocalChatState {
  executionProfile?:{ device:string;quantization:string;contextWindow:number;maxTokens:number }
  sessionId: string
  provider: string
  model: string
  supported: boolean
  state: 'unloaded' | 'loading' | 'ready' | 'sleeping' | 'unloading' | 'error'
  canSend: boolean
  error?: string
  activeModel?: string
  preferences: { autoLoadOnChatOpen: boolean; maxResidentModels: number }
}
/** UI request state; an older engine value never admits a changed model. */
export interface LocalChatSnapshot {
  visible: boolean
  busy: boolean
  generating?: boolean | undefined
  tokensPerSecond?: number | undefined
  value?: LocalChatState | undefined
  error?: string | undefined
}
const OWNER = 'alaira-model-residency'

/** Validate local wire state before using it to enable message submission.
 * @param value Untrusted JSON returned by the Host.
 * @returns Whether the complete UI admission fields are valid.
 */
export function isLocalChatState(value: unknown): value is LocalChatState {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Record<string, unknown>
  const preferences = row.preferences
  return typeof row.sessionId === 'string' && typeof row.provider === 'string' && typeof row.model === 'string'
    && typeof row.supported === 'boolean' && typeof row.canSend === 'boolean'
    && typeof row.state === 'string' && ['unloaded', 'loading', 'ready', 'sleeping', 'unloading', 'error'].includes(row.state)
    && (!row.provider.startsWith('alaira-') || !row.canSend || row.supported && (row.state === 'ready' || row.state === 'sleeping'))
    && (row.error === undefined || typeof row.error === 'string')
    && typeof preferences === 'object' && preferences !== null && 'autoLoadOnChatOpen' in preferences
    && typeof preferences.autoLoadOnChatOpen === 'boolean' && 'maxResidentModels' in preferences
    && Number.isInteger(preferences.maxResidentModels)
    && Number(preferences.maxResidentModels) >= 1
    && Number(preferences.maxResidentModels) <= 2
}

/** Register a polled resource; no subscriber means no engine polling.
 * @param ctx Client context owning the provider registration.
 */
export function registerLocalChatResource(ctx: Context): void {
  ctx.effect(() => ctx.resources.register({
    protocol: 'alaira-chat',
    async *open(address, { signal }) {
      const sessionId = new URL(address).searchParams.get('sessionId') ?? ''
      do {
        try {
          const value = await localRequest<unknown>(`/chat/state?sessionId=${encodeURIComponent(sessionId)}`, undefined, signal)
          if (!isLocalChatState(value)) throw new Error('Invalid local model state')
          if (signal.aborted) return
          yield { ok: true, value }
        } catch (error) {
          if (signal.aborted) return
          yield { ok: false, error: Object.assign(new Error(error instanceof Error ? error.message : String(error)), { code: 'gateway/bad-request' as const, details: {}, isDSHRemoteError: true as const }) }
        }
        await new Promise<void>((resolve) => {
          const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve() }
          const timer = setTimeout(done, 1500)
          signal.addEventListener('abort', done, { once: true })
          if (signal.aborted) done()
        })
      } while (!signal.aborted)
    },
  }), 'alaira: chat model residency resource')
}

/** Own a chat's observation and block only this plugin's composer reason. */
export class LocalChatController {
  private readonly data = createSnapshotStore<LocalChatSnapshot>({ visible: false, busy: false })
  readonly store: ObservableSnapshot<LocalChatSnapshot>
  private readers = 0
  private releaseResource: (() => void) | undefined
  private releaseMetrics: (() => void) | undefined
  private releaseSelection: (() => void) | undefined
  private revision = 0
  private generation = 0
  private closed = false
  private route = ''

  constructor(
    private readonly sessionId: SessionId,
    private readonly directory: ObservableSnapshot<ModelDirectoryState>,
    private readonly resources: Context['resources'],
    private readonly blocks: ComposerBlocks,
    private readonly t: (key: LocalModelsKey) => string,
    private readonly request: (path: string, body: object) => Promise<unknown> = localRequest,
  ) {
    this.store = {
      getSnapshot: () => this.data.getSnapshot(),
      subscribe: (listener) => {
        if (this.closed) return () => {}
        const release = this.data.subscribe(listener)
        if (this.readers++ === 0) {
          this.releaseSelection = this.directory.subscribe(() => this.syncSelection())
          this.syncSelection()
        }
        return () => {
          release()
          if (--this.readers === 0) { this.detach(); this.releaseSelection?.(); this.releaseSelection = undefined }
        }
      },
    }
  }

  private detach(): void {
    this.releaseResource?.()
    this.releaseResource = undefined
    this.releaseMetrics?.()
    this.releaseMetrics = undefined
  }

  private syncSelection(): void {
    const directory = this.directory.getSnapshot()
    const selected = directory.pending ?? directory.current
    const local = selected?.provider.startsWith('alaira-') === true
    const route = selected ? `${selected.provider}/${selected.model}` : ''
    if (route === this.route && this.releaseResource) return
    this.route = route
    this.generation++
    this.detach()
    this.data.set({ visible: local, busy: false })
    const waitingForDirectory = !selected && directory.status !== 'ready' && directory.status !== 'error'
    this.blocks.set(this.sessionId, waitingForDirectory ? { reason: this.t('chatChecking') } : !selected ? { reason: this.t('chatNoLocalModel') } : local ? { reason: this.t('chatLoadRequired') } : undefined, OWNER)
    if (!local || !selected) return
    const source = this.resources.source(`dsh-resource://alaira-chat/state?sessionId=${encodeURIComponent(this.sessionId)}&route=${encodeURIComponent(route)}&revision=${this.revision}`)
    const generation = this.generation
    const update = () => {
      if (generation !== this.generation || this.closed) return
      const snapshot = source.getSnapshot()
      const value = snapshot.status === 'live' && isLocalChatState(snapshot.value) && snapshot.value.sessionId === this.sessionId && snapshot.value.provider === selected.provider && snapshot.value.model === selected.model ? snapshot.value : undefined
      const busy = this.data.getSnapshot().busy
      const error = snapshot.status === 'failed' ? snapshot.failure?.message : value?.error
      this.data.set({ ...this.data.getSnapshot(), visible: true, busy, value, error })
      this.blocks.set(this.sessionId, value?.canSend && !busy ? undefined : { reason: this.t(value?.state === 'loading' ? 'chatLoading' : 'chatLoadRequired') }, OWNER)
    }
    this.releaseResource = source.subscribe(update)
    update()
    const metrics = this.resources.source(`dsh-resource://alaira-metrics/state?sessionId=${encodeURIComponent(this.sessionId)}&route=${encodeURIComponent(route)}`)
    const updateMetrics = () => {
      if (generation !== this.generation || this.closed) return
      const frame = metrics.getSnapshot()
      const value = frame.status === 'live' && frame.value && typeof frame.value === 'object' ? frame.value as { sessionId?: unknown; provider?: unknown; model?: unknown; request?: { status?: unknown; nativeTiming?: { tokensPerSecond?: unknown } } | null } : undefined
      const matches = value?.sessionId === this.sessionId && value.provider === selected.provider && value.model === selected.model
      const request = matches ? value.request : undefined
      const generating = request?.status === 'running'
      const observedRate = request?.nativeTiming?.tokensPerSecond
      const tokensPerSecond = generating && typeof observedRate === 'number' && Number.isFinite(observedRate) && observedRate > 0 ? observedRate : undefined
      this.data.set({ ...this.data.getSnapshot(), generating, tokensPerSecond })
    }
    this.releaseMetrics = metrics.subscribe(updateMetrics)
    updateMetrics()
  }

  /** Ask the Host to load or unload, then reread the actual engine state.
   * @param action Explicit button intent.
   * @returns Fulfillment after the Host operation settles; errors remain visible with retry.
   */
  async mutate(action: 'load' | 'unload'): Promise<void> {
    if (this.closed || this.data.getSnapshot().busy) return
    const generation = this.generation
    this.data.set({ ...this.data.getSnapshot(), busy: true, error: undefined })
    this.blocks.set(this.sessionId, { reason: this.t(action === 'load' ? 'chatLoading' : 'chatUnloading') }, OWNER)
    let error: string | undefined
    try { await this.request(`/chat/${action}`, { sessionId: this.sessionId }) }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure) }
    if (generation !== this.generation || this.closed) return
    if (this.readers === 0) { this.data.set({ ...this.data.getSnapshot(), busy: false, error }); return }
    this.revision++
    this.detach()
    this.syncSelection()
    if (error) this.data.set({ ...this.data.getSnapshot(), error })
  }

  /** Reopen the engine resource after a failed observation without requesting a load. */
  refresh(): void { this.revision++; this.detach(); this.syncSelection() }

  /** Stop observation and release only this controller's composer block. */
  dispose(): void {
    this.closed = true
    this.detach()
    this.releaseSelection?.()
    this.blocks.set(this.sessionId, undefined, OWNER)
  }
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface ResourceProtocolMap { 'alaira-chat': LocalChatState }
}
