/** Explicit per-chat loading backed by real native process state. */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { LlmError, type GenerateOptions } from '@deepseek-ai/dsh-llm'
import { object } from './catalog.ts'
import type { ChatEngines, EngineSelection as ChatModelSelection } from './engine-registry.ts'
export type { EngineSelection as ChatModelSelection } from './engine-registry.ts'

/** Durable preferences; residency itself is always queried from the native process. */
export interface ChatLoadPreferences { autoLoadOnChatOpen: boolean; maxResidentModels: number }
/** Wire snapshot for the selected chat. Cloud routes remain available without local memory controls. */
export interface ChatLoadState extends ChatModelSelection {
  sessionId: string
  supported: boolean
  state: 'unloaded' | 'loading' | 'ready' | 'sleeping' | 'unloading' | 'error'
  canSend: boolean
  error?: string
  activeModel?: string
  preferences: ChatLoadPreferences
}

/** Coordinate user intent with the existing adapter queue and bounded native runtime pool. */
export class ChatResidency {
  private preferences: ChatLoadPreferences
  private readonly loading = new Map<string, number>()
  private readonly errors = new Map<string, string>()
  private readonly unloading = new Set<string>()
  private actionRevision = 0
  private viewRevision = 0

  constructor(private readonly path: string, private readonly engines: ChatEngines,
    private readonly selection: (sessionId: string) => Promise<ChatModelSelection>, initial: ChatLoadPreferences,
    private readonly remember: (sessionId: string, selected: ChatModelSelection) => Promise<void>,
    private readonly onPrepared?:(selection:ChatModelSelection,milliseconds:number)=>void,
  ) {
    this.preferences = { ...initial }
  }

  /** Durable user choices projected in the existing local-model settings response. */
  get settings(): ChatLoadPreferences { return { ...this.preferences } }

  /** Revision of explicit memory intent; replacement workflows reject newer actions before continuing. */
  get operationRevision():number{return this.actionRevision}

  /** Read validated preferences; absence retains explicit deployment defaults. */
  async init(): Promise<void> {
    let content: string
    try { content = await readFile(this.path, 'utf8') }
    catch (error) { if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') { await this.engines.resize(this.preferences.maxResidentModels); return }; throw error }
    this.preferences = this.parse(object(JSON.parse(content)))
    await this.engines.resize(this.preferences.maxResidentModels)
  }

  private parse(value: Record<string, unknown>): ChatLoadPreferences {
    if (typeof value.autoLoadOnChatOpen !== 'boolean' || !Number.isInteger(value.maxResidentModels) || typeof value.maxResidentModels !== 'number' || value.maxResidentModels < 1 || value.maxResidentModels > 2) throw new Error('Invalid chat loading preferences')
    return { autoLoadOnChatOpen: value.autoLoadOnChatOpen, maxResidentModels: value.maxResidentModels }
  }

  /** Persist preferences after serializing capacity changes with active generation.
   * @param value Untrusted request object with both preference fields.
   * @returns Validated persisted preferences.
   */
  async configure(value: Record<string, unknown>): Promise<ChatLoadPreferences> {
    const next = this.parse(value)
    return this.engines.control(async () => {
      const temporary = `${this.path}.${randomUUID()}.tmp`
      try {
        await this.engines.resize(next.maxResidentModels)
        await mkdir(dirname(this.path), { recursive: true })
        await writeFile(temporary, JSON.stringify(next), { flag: 'wx', mode: 0o600 })
        await rename(temporary, this.path)
        this.preferences = next
        return { ...next }
      } catch (error) {
        await this.engines.resize(this.preferences.maxResidentModels)
        throw error
      } finally { await rm(temporary, { force: true }) }
    })
  }

  /** Query the selected chat and the actual engine without waking a sleeping model.
   * @param sessionId Authenticated owner-selected Session identity.
   * @returns Current native state, admission and preferences.
   */
  async state(sessionId: string): Promise<ChatLoadState> {
    const selected = await this.selection(sessionId)
    const key = JSON.stringify([selected.provider,selected.model])
    const base = { ...selected, sessionId, preferences: { ...this.preferences } }
    if (!this.engines.supports(selected.provider)) {
      const unsupported = selected.provider.startsWith('alaira-')
      return { ...base, supported: false, state: 'unloaded', canSend: !unsupported, ...(unsupported ? { error: 'Select a local engine with explicit chat loading support.' } : {}) }
    }
    const activeModel = (await this.engines.residents())[0]?.model
    const actual = await this.engines.state(selected)
    const healthy = actual.state === 'ready' || actual.state === 'sleeping'
    const error = healthy ? undefined : this.errors.get(key) ?? actual.error
      ?? (actual.state === 'unknown' || actual.state === 'error' ? 'The native engine could not confirm model residency. Retry Load.' : undefined)
    const state = this.unloading.has(key) || actual.state === 'unloading' ? 'unloading'
      : this.loading.has(key) || actual.state === 'loading' ? 'loading'
        : actual.state === 'ready' || actual.state === 'sleeping' ? actual.state
          : error ? 'error' : 'unloaded'
    return {
      ...base,supported:true,state,canSend:state==='ready'||state==='sleeping',
      ...(activeModel===undefined?{}:{ activeModel }),...(error?{ error }:{}),
    }
  }

  /** Explicitly prepare the selected model; superseded opens are cancelled by the existing adapter.
   * @param sessionId Chat whose durable selection should be loaded.
   * @returns A fresh engine-derived snapshot after preparation settles.
   */
  async load(sessionId: string): Promise<ChatLoadState> {
    ++this.viewRevision
    const revision = ++this.actionRevision
    const selected = await this.selection(sessionId)
    return this.loadSelection(sessionId, selected, revision)
  }

  private async loadSelection(sessionId: string, selected: ChatModelSelection, revision: number, priority: 'user' | 'background' = 'user'): Promise<ChatLoadState> {
    const key = JSON.stringify([selected.provider,selected.model])
    if (!this.engines.supports(selected.provider)) throw new Error('Select a supported local model before loading')
    if (revision !== this.actionRevision) return this.state(sessionId)
    await this.remember(sessionId, selected)
    const retained = await this.selection(sessionId)
    if (retained.provider !== selected.provider || retained.model !== selected.model) return this.state(sessionId)
    if (revision !== this.actionRevision) return this.state(sessionId)
    this.errors.delete(key)
    this.loading.set(key, (this.loading.get(key) ?? 0) + 1)
    const started=performance.now()
    try {
      await this.engines.load(selected, () => revision === this.actionRevision, priority)
    }
    catch (error) { this.errors.set(key, error instanceof Error ? error.message : String(error)); throw error }
    finally {
      const current = this.loading.get(key)
      const count = current === undefined ? 0 : current - 1
      if (count) this.loading.set(key, count)
      else this.loading.delete(key)
    }
    const state=await this.state(sessionId)
    if(revision===this.actionRevision&&state.provider===selected.provider
      &&state.model===selected.model&&state.canSend)
      this.onPrepared?.(selected,performance.now()-started)
    return state
  }

  /** Release the selected model's process while retaining the chat's durable model selection.
   * @param sessionId Chat whose selected local model should unload.
   * @returns Native state after process exit.
   */
  async unload(sessionId: string): Promise<ChatLoadState> {
    ++this.viewRevision
    const revision = ++this.actionRevision
    const selected = await this.selection(sessionId)
    if (revision !== this.actionRevision) return this.state(sessionId)
    const key = JSON.stringify([selected.provider,selected.model])
    this.engines.cancelPreparation(selected)
    this.unloading.add(key)
    try { await this.engines.control(()=>this.engines.unload(selected)); this.errors.delete(key) }
    finally { this.unloading.delete(key) }
    return this.state(sessionId)
  }

  /** Respect explicit cold startup while switching an existing resident model when another chat opens.
   * @param sessionId Opened chat identity; background subagents do not call this method.
   */
  async opened(sessionId: string): Promise<void> {
    const view = ++this.viewRevision
    const action = this.actionRevision
    const selected = await this.selection(sessionId)
    if (view !== this.viewRevision || action !== this.actionRevision) return
    if (!this.engines.supports(selected.provider)) return
    const resident = await this.engines.residents()
    if(view!==this.viewRevision||action!==this.actionRevision)return
    const replacing = resident.length > 0 && !resident.some(row=>this.engines.matches(selected,row))
    if (this.preferences.autoLoadOnChatOpen || replacing || this.loading.size > 0) {
      await this.loadSelection(sessionId, selected, ++this.actionRevision, 'background')
    }
  }

  /** Reject unloaded local messages at the provider executor, including non-UI callers.
   * @param options Request whose session and selected model must be loaded before inference.
   */
  async admit(options: GenerateOptions): Promise<void> {
    if(this.engines.supports(options.provider)){
      if(!options.sessionId)throw new LlmError('Load the local model in a chat before sending a message.','INVALID_REQUEST')
      const state=await this.state(String(options.sessionId))
      if(state.provider!==options.provider||state.model!==options.model||!state.canSend)throw new LlmError('The selected model is not loaded. Press Load before sending a message.','INVALID_REQUEST')
      return
    }
    throw new LlmError('This local engine does not support explicit chat loading yet.', 'UNSUPPORTED_OPTION')
  }
}
