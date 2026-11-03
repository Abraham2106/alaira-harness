/** Explicit per-chat loading backed by real native process state. */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { LlmError, type GenerateOptions } from '@deepseek-ai/dsh-llm'
import { object } from './catalog.ts'

/** Durable preferences; residency itself is always queried from the native process. */
export interface ChatLoadPreferences { autoLoadOnChatOpen: boolean; maxResidentModels: number }
/** Selection owned and persisted by the existing Session controller. */
export interface ChatModelSelection { provider: string; model: string }
/** Native memory port; implementations retain ownership of processes and confirm release before resolving. */
export interface ChatModelMemory {
  /** Owned resident aliases; querying does not start or wake a model. */
  readonly residentModels: readonly string[]
  /** Read native state without waking; absence means this owner has no slot for the model. */
  modelStatus(model: string): Promise<{ residency: string; error?: string | undefined } | undefined>
  /** Apply capacity only after excess native processes have exited. */
  resize(maximum: number): Promise<void>
  /** Stop one alias or all owned models, awaiting native process exit. */
  stop(model?: string): Promise<unknown>
}
/** Preparation port; serialization belongs to the shared engine scheduler, not a concrete transport. */
export interface ChatModelPreparation {
  /** Prepare or reuse a model; superseded preparation does not cancel active generations. */
  prepare(model: string): Promise<void>
  /** Cancel only the named background preparation. */
  cancelPreparation(model: string): void
  /** Serialize native control with admitted generation and load operations. */
  control<T>(action: () => Promise<T>): Promise<T>
}
/** Native memory operations for additional installed local engines, sharing the llama adapter queue. */
export interface AdditionalChatEngines {
  supports(provider:string):boolean
  state(selection:ChatModelSelection):Promise<{ state:ChatLoadState['state'];error?:string }>
  load(selection:ChatModelSelection):Promise<void>
  unload(selection:ChatModelSelection):Promise<void>
  residents():Promise<ChatModelSelection[]>
}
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

  constructor(private readonly path: string, private readonly pool: ChatModelMemory, private readonly adapter: ChatModelPreparation,
    private readonly selection: (sessionId: string) => Promise<ChatModelSelection>, initial: ChatLoadPreferences,
    private readonly remember: (sessionId: string, selected: ChatModelSelection) => Promise<void>,
    private readonly additional?:AdditionalChatEngines,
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
    catch (error) { if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') { await this.pool.resize(this.preferences.maxResidentModels); return }; throw error }
    this.preferences = this.parse(object(JSON.parse(content)))
    await this.pool.resize(this.preferences.maxResidentModels)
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
    return this.adapter.control(async () => {
      const temporary = `${this.path}.${randomUUID()}.tmp`
      try {
        await this.pool.resize(next.maxResidentModels)
        await mkdir(dirname(this.path), { recursive: true })
        await writeFile(temporary, JSON.stringify(next), { flag: 'wx', mode: 0o600 })
        await rename(temporary, this.path)
        this.preferences = next
        return { ...next }
      } catch (error) {
        await this.pool.resize(this.preferences.maxResidentModels)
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
    const activeModel = this.pool.residentModels[0]
    const base = { ...selected, sessionId, preferences: { ...this.preferences }, ...(activeModel === undefined ? {} : { activeModel }) }
    if (selected.provider !== 'alaira-llamacpp') {
      if(this.additional?.supports(selected.provider)){
        const native=await this.additional.state(selected)
        const observed=this.unloading.has(selected.model)?'unloading':this.loading.has(selected.model)?'loading':native.state
        const error=observed==='ready'||observed==='sleeping'?undefined:this.errors.get(selected.model)??native.error
        const state=observed==='unloaded'&&error?'error':observed
        return { ...base,supported:true,state,canSend:state==='ready'||state==='sleeping',...(error?{ error }:{}) }
      }
      const unsupported = selected.provider.startsWith('alaira-')
      return { ...base, supported: false, state: 'unloaded', canSend: !unsupported, ...(unsupported ? { error: 'This local engine does not support persistent chat loading yet. Select llama.cpp.' } : {}) }
    }
    const actual = await this.pool.modelStatus(selected.model)
    const healthy = actual?.residency === 'ready' || actual?.residency === 'sleeping'
    const recognized = !actual || ['ready', 'sleeping', 'loading', 'unloading', 'unloaded', 'error'].includes(actual.residency)
    const error = healthy ? undefined : this.errors.get(selected.model) ?? actual?.error
      ?? (!recognized || actual?.residency === 'error' ? 'The native engine could not confirm model residency. Retry Load.' : undefined)
    const state = this.unloading.has(selected.model) || actual?.residency === 'unloading' ? 'unloading'
      : this.loading.has(selected.model) || actual?.residency === 'loading' ? 'loading'
        : actual?.residency === 'ready' || actual?.residency === 'sleeping' ? actual.residency
          : error ? 'error' : 'unloaded'
    return { ...base, supported: true, state, canSend: state === 'ready' || state === 'sleeping', ...(error ? { error } : {}) }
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

  private async loadSelection(sessionId: string, selected: ChatModelSelection, revision: number): Promise<ChatLoadState> {
    if (selected.provider !== 'alaira-llamacpp'&&!this.additional?.supports(selected.provider)) throw new Error('Select a supported local model before loading')
    if (revision !== this.actionRevision) return this.state(sessionId)
    await this.remember(sessionId, selected)
    const retained = await this.selection(sessionId)
    if (retained.provider !== selected.provider || retained.model !== selected.model) return this.state(sessionId)
    if (revision !== this.actionRevision) return this.state(sessionId)
    this.errors.delete(selected.model)
    this.loading.set(selected.model, (this.loading.get(selected.model) ?? 0) + 1)
    const started=performance.now()
    try {
      if (selected.provider === 'alaira-llamacpp') await this.adapter.prepare(selected.model)
      else await this.adapter.control(async () => {
        if (revision !== this.actionRevision) return
        if (!this.additional) throw new Error('Additional chat engines are unavailable')
        await this.pool.stop()
        await this.additional.load(selected)
      })
    }
    catch (error) { this.errors.set(selected.model, error instanceof Error ? error.message : String(error)); throw error }
    finally {
      const current = this.loading.get(selected.model)
      const count = current === undefined ? 0 : current - 1
      if (count) this.loading.set(selected.model, count)
      else this.loading.delete(selected.model)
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
    this.adapter.cancelPreparation(selected.model)
    this.unloading.add(selected.model)
    try { await this.adapter.control(async()=>{if(selected.provider==='alaira-llamacpp')await this.pool.stop(selected.model);else if(this.additional?.supports(selected.provider))await this.additional.unload(selected)}); this.errors.delete(selected.model) }
    finally { this.unloading.delete(selected.model) }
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
    if (selected.provider !== 'alaira-llamacpp'&&!this.additional?.supports(selected.provider)) return
    const resident = [...this.pool.residentModels.map(model=>({ provider:'alaira-llamacpp',model })),...(await this.additional?.residents()??[])]
    if(view!==this.viewRevision||action!==this.actionRevision)return
    if (this.preferences.autoLoadOnChatOpen || resident.length > 0 && !resident.some(row=>row.provider===selected.provider&&(row.model===selected.model||row.provider==='alaira-ollama'&&row.model.replace(/:latest$/,'')===selected.model.replace(/:latest$/,''))) || this.loading.size > 0) await this.loadSelection(sessionId, selected, ++this.actionRevision)
  }

  /** Reject unloaded local messages at the provider executor, including non-UI callers.
   * @param options Request whose session and selected model must be loaded before inference.
   */
  async admit(options: GenerateOptions): Promise<void> {
    if(this.additional?.supports(options.provider)){
      if(!options.sessionId)throw new LlmError('Load the local model in a chat before sending a message.','INVALID_REQUEST')
      const state=await this.state(String(options.sessionId))
      if(state.provider!==options.provider||state.model!==options.model||!state.canSend)throw new LlmError('The selected model is not loaded. Press Load before sending a message.','INVALID_REQUEST')
      return
    }
    if (options.provider !== 'alaira-llamacpp') throw new LlmError('This local engine does not support explicit chat loading yet. Select llama.cpp.', 'UNSUPPORTED_OPTION')
    if (!options.sessionId) throw new LlmError('Load the local model in a chat before sending a message.', 'INVALID_REQUEST')
    const selected = await this.selection(String(options.sessionId))
    const status = await this.pool.modelStatus(options.model)
    if (selected.provider !== options.provider || selected.model !== options.model || this.unloading.has(options.model) || status?.residency !== 'ready' && status?.residency !== 'sleeping') throw new LlmError('The selected model is not loaded. Press Load before sending a message.', 'INVALID_REQUEST')
  }
}
