import { localModelDescription } from './model-display.ts'
/** Native QVAC SDK bridge. Weights stay local; Harness retains tool execution ownership. */
import { parseModelDefaults, type ModelDefaults } from './model-definitions.ts'
import { pathToFileURL } from 'node:url'
import { isAbsolute, resolve } from 'node:path'
import { LlmAdapter, LlmError, ToolCallId } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'

/** Minimal SDK 0.22 surface, loaded from the separately managed runtime. */
export interface QvacSdk {
  loadModel(options: Record<string, unknown>, rpcOptions?: { timeout: number }): Promise<string> & { requestId?: string }
  unloadModel(options: { modelId: string; autoClose?: boolean }): Promise<unknown>
  getLoadedModelInfo?(options: { modelId: string }, rpcOptions?: { timeout: number }): Promise<unknown>
  completion(options: Record<string, unknown>): {
    requestId: string
    events: AsyncIterable<Record<string, unknown>>
    final: Promise<{ stopReason?: string; toolCalls: unknown[]; toolErrors?: unknown[] }>
  }
  cancel(options: { requestId: string }): Promise<unknown>
  close(): Promise<unknown>
  getSystemResources?(input?: Record<string, unknown>): Promise<unknown>
  assessModelFit?(input:Record<string,unknown>):Promise<unknown>
}

/** A library entry approved for native inference by the library owner. */
export interface QvacModel { id: string; name: string; path: string; size?: number }

/** Explicit local resource policy; the fitter still validates every load. */
export interface QvacAdapterOptions { contextWindow?: number; device?: 'cpu' | 'gpu'; probeTimeoutMs?: number }

/** Load the installed SDK without silently downloading a runtime or model.
 * @returns The validated managed SDK module.
 */
export async function loadQvacSdk(): Promise<QvacSdk> {
  const directory = process.env['QVAC_SDK_PATH']
  if (!directory || !isAbsolute(directory)) throw new Error('QVAC_SDK_PATH must point to the installed @qvac/sdk directory.')
  const sdk: unknown = await import(/* @vite-ignore */ pathToFileURL(resolve(directory, 'dist/src/index.js')).href)
  if (typeof sdk !== 'object' || sdk === null || !['loadModel', 'unloadModel', 'completion', 'cancel', 'close'].every(key => typeof (sdk as Record<string, unknown>)[key] === 'function')) throw new Error('The managed QVAC runtime does not expose the SDK 0.22 API.')
  return sdk as QvacSdk
}

/** Resolve local GGUF records on every request, including resumed conversations. */
export class QvacAdapter extends LlmAdapter {
  private sdk: Promise<QvacSdk> | undefined
  private queue: Promise<void> = Promise.resolve()
  private health: { checkedAt: number; value: Promise<unknown> } | undefined
  private readonly options: Required<QvacAdapterOptions>
  private resident: { alias: string; modelId: string; configuration: ModelDefaults } | undefined
  private loadingAlias: string | undefined
  private readonly residencyErrors = new Map<string, string>()

  constructor(
    private readonly models: () => readonly QvacModel[],
    private readonly verify: (id: string) => Promise<QvacModel>,
    private readonly load: () => Promise<QvacSdk> = loadQvacSdk,
    options: QvacAdapterOptions = {},
    private readonly defaults: (model: string) => Promise<ModelDefaults> = async () => ({ load: {}, generation: {} }),
  ) {
    super()
    const contextWindow = options.contextWindow ?? 4096
    const device = options.device ?? 'cpu'
    const probeTimeoutMs = options.probeTimeoutMs ?? 60_000
    if (!Number.isInteger(contextWindow) || contextWindow < 128 || contextWindow > 131072) throw new RangeError('QVAC contextWindow must be an integer from 128 to 131072.')
    if (device !== 'cpu' && device !== 'gpu') throw new TypeError('QVAC device must be cpu or gpu.')
    if (!Number.isInteger(probeTimeoutMs) || probeTimeoutMs < 1_000 || probeTimeoutMs > 300_000) throw new RangeError('QVAC probeTimeoutMs must be an integer from 1000 to 300000.')
    this.options = { contextWindow, device, probeTimeoutMs }
  }

  override providerInfo(provider: string): { id: string; name: string } { return { id: provider, name: 'QVAC local' } }

  /** Resolve model-specific settings without starting the native SDK. */
  async configuration(model: string): Promise<ModelDefaults> {
    return this.plan(await this.defaults(model))
  }

  private plan(value: ModelDefaults): ModelDefaults {
    const defaults = parseModelDefaults(value, 'qvac')
    const contextWindow = Math.min(defaults.load.contextWindow ?? this.options.contextWindow, this.options.contextWindow)
    return {
      load: { contextWindow },
      generation: {
        ...defaults.generation,
        maxTokens: Math.min(defaults.generation.maxTokens ?? 1024, Math.floor(contextWindow / 2)),
      },
    }
  }

  /** Native residency is authoritative; submitted settings are not native readback. */
  async configurationState(model: string) {
    const defaults = await this.defaults(model), planned = this.plan(defaults), state = await this.modelState(model)
    const contextWindow = planned.load.contextWindow ?? this.options.contextWindow
    const maxTokens = planned.generation.maxTokens ?? Math.floor(contextWindow / 2)
    const requested = {
      ...planned,
      modelId: model,
      fingerprint: JSON.stringify(defaults),
      contextWindow,
      maxTokens,
      cacheType: null,
      device: this.options.device,
      requested: defaults,
    }
    const submitted = state.state === 'ready' && this.resident?.alias === model ? { load: structuredClone(this.resident.configuration.load), device: this.options.device } : null
    return { engine: 'qvac', state: state.state, requested, submitted, applied: null, appliedSource: 'unavailable', reloadRequired: submitted !== null && requested.load.contextWindow !== submitted.load.contextWindow }
  }

  /** Native handles owned by this adapter; readiness is queried separately. */
  get residentModels(): readonly string[] { return this.resident ? [this.resident.alias] : [] }

  /** Load one verified model explicitly and retain its native handle until Unload.
   * @param model Registered library alias.
   * @returns Fulfillment after native loading and introspection succeed.
   */
  async loadModel(model: string): Promise<void> {
    this.loadingAlias = model
    try {
      await this.control(async () => {
        const sdk = await (this.sdk ??= this.load().catch((error) => { this.sdk = undefined; throw error }))
        if (!sdk.getLoadedModelInfo) throw new Error('This QVAC runtime cannot report native residency; persistent chat loading is unavailable.')
        if (this.resident?.alias === model && (await this.inspectResident(sdk)).state === 'ready') return
        await this.releaseResident(sdk)
        const loaded = await this.loadVerified(sdk, model)
        this.resident = { alias: model, ...loaded }
        try { const state = await this.inspectResident(sdk); if (state.state !== 'ready') throw new Error(state.error ?? 'QVAC did not retain the loaded model') }
        catch (error) { await this.releaseResident(sdk); throw error }
      })
      this.residencyErrors.delete(model)
    } catch (error) { this.residencyErrors.set(model, error instanceof Error ? error.message : String(error)); throw error }
    finally { if (this.loadingAlias === model) this.loadingAlias = undefined }
  }

  /** Wait for generation, release the native handle and confirm it is absent.
   * @param model Optional library alias; omission unloads the adapter-owned model.
   * @returns Fulfillment after native unload and absence confirmation.
   */
  async unloadModel(model?: string): Promise<void> {
    await this.control(async () => {
      if (!this.resident || model !== undefined && this.resident.alias !== model) return
      const alias = this.resident.alias
      const sdk = await (this.sdk ??= this.load().catch((error) => { this.sdk = undefined; throw error }))
      await this.releaseResident(sdk)
      this.residencyErrors.delete(alias)
    })
  }

  /** Ask the native worker about the retained handle without loading a model.
   * @param model Library alias selected by the chat.
   * @returns Engine-observed residency, or an explicit unsupported/error state.
   */
  async modelState(model: string): Promise<{ state: 'ready' | 'unloaded' | 'loading' | 'error'; error?: string }> {
    if (this.loadingAlias === model) return { state: 'loading' }
    if (this.resident?.alias === model && this.sdk) return this.inspectResident(await this.sdk)
    const error = this.residencyErrors.get(model)
    return error ? { state: 'error', error } : { state: 'unloaded' }
  }

  private async control<T>(action: () => Promise<T>): Promise<T> {
    const previous = this.queue
    let release: () => void = () => undefined
    this.queue = new Promise<void>((resolveQueue) => { release = resolveQueue })
    await previous
    try { return await action() } finally { release() }
  }

  private missingModel(error: unknown): boolean { return error instanceof Error && (error.name === 'ModelNotFoundError' || 'code' in error && error.code === 52002) }

  private async inspectResident(sdk: QvacSdk): Promise<{ state: 'ready' | 'unloaded' | 'error'; error?: string }> {
    if (!this.resident) return { state: 'unloaded' }
    if (!sdk.getLoadedModelInfo) return { state: 'error', error: 'QVAC native residency introspection is unavailable.' }
    try {
      const info = await sdk.getLoadedModelInfo({ modelId: this.resident.modelId }, { timeout: 10000 })
      if (!info || typeof info !== 'object' || !('modelId' in info) || info.modelId !== this.resident.modelId) throw new Error('QVAC returned invalid loaded-model metadata')
      return { state: 'ready' }
    } catch (error) {
      if (this.missingModel(error)) { this.resident = undefined; return { state: 'unloaded' } }
      return { state: 'error', error: error instanceof Error ? error.message : String(error) }
    }
  }

  private async releaseResident(sdk: QvacSdk): Promise<void> {
    const resident = this.resident
    if (!resident) return
    try { await sdk.unloadModel({ modelId: resident.modelId, autoClose: false }) }
    catch (error) { if (!this.missingModel(error)) throw error }
    if (sdk.getLoadedModelInfo) {
      let absent = false
      try {
        await sdk.getLoadedModelInfo({ modelId: resident.modelId }, { timeout: 10000 })
      } catch (error) {
        if (this.missingModel(error)) absent = true
        else throw error
      }
      if (!absent) throw new Error('QVAC still reports the model loaded after Unload')
    }
    this.resident = undefined
  }

  private async loadVerified(
    sdk: QvacSdk,
    model: string,
    signal?: AbortSignal,
  ): Promise<{ modelId: string; configuration: ModelDefaults }> {
    const entry = await this.verify(model)
    const configuration = await this.configuration(model)
    signal?.throwIfAborted()
    const loading = sdk.loadModel({ modelSrc: entry.path, modelType: 'llamacpp-completion', modelConfig: { ctx_size: configuration.load.contextWindow, parallel: 1, device: this.options.device }, requireSecureTransport: true, modelFitPolicy: 'refuse' }, { timeout: Math.max(this.options.probeTimeoutMs, 180000) })
    const cancelLoad = (): void => { if (loading.requestId) void sdk.cancel({ requestId: loading.requestId }).catch(() => {}) }
    signal?.addEventListener('abort', cancelLoad, { once: true })
    if (signal?.aborted) cancelLoad()
    try { return { modelId: await loading, configuration } } catch (error) { cancelLoad(); throw error } finally { signal?.removeEventListener('abort', cancelLoad) }
  }

  /** One SDK client, shared with fit labeling so the panel does not boot a second Bare worker.
   * @returns The managed SDK. A failed import is not cached.
   */
  openSdk(): Promise<QvacSdk> {
    return this.sdk ??= this.load().catch((error) => { this.sdk = undefined; throw error })
  }

  /** Probe the native worker, caching each outcome for one minute to avoid repeated worker boots.
   * @returns Native worker system resources after a successful RPC round trip.
   */
  probe(): Promise<unknown> {
    if (this.health && Date.now() - this.health.checkedAt < 60_000) return this.health.value
    const value = (async () => {
      const sdk = await this.openSdk()
      if (!sdk.getSystemResources) throw new Error('QVAC worker health API is unavailable.')
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        return await Promise.race([sdk.getSystemResources(), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('QVAC native worker health check timed out.')), this.options.probeTimeoutMs) })])
      } finally { clearTimeout(timer) }
    })()
    this.health = { checkedAt: Date.now(), value }
    return value
  }

  /** Ask the native SDK fitter about a verified local file, without generating text.
   * @param id Registered library model identifier.
   * @returns The SDK's advisory verdict, bounds, reasons and assumptions.
   */
  async assess(id:string):Promise<unknown> {
    const entry=await this.verify(id)
    const configuration=await this.configuration(id)
    const sdk=await this.openSdk()
    if(!sdk.assessModelFit)throw new Error('Installed QVAC SDK does not expose native fit assessment.')
    let timer:ReturnType<typeof setTimeout>|undefined
    try{return await Promise.race([sdk.assessModelFit({ models:[{ modelSrc:entry.path,modelType:'llamacpp-completion',modelConfig:{ ctx_size:configuration.load.contextWindow,parallel:1,device:this.options.device } }],execution:'sequential',policy:'interactive-v1' }),new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>reject(new Error('Native fit assessment timed out.')),30000)})])}
    finally{clearTimeout(timer)}
  }
  override listModels(provider: string): Promise<readonly LlmModelInfo[]> { return Promise.resolve(this.models().map(model => ({ provider, id: model.id, name: model.name, description: localModelDescription(model), inputModalities: ['text'] }))) }
  override async resolveModel(provider: string, model: string): Promise<LlmModelInfo & { context: { contextWindow: number } }> {
    const entry = this.models().find(candidate => candidate.id === model)
    if (!entry) throw new LlmError('The selected GGUF is no longer registered in the local library.', 'UNKNOWN_MODEL')
    const requested = await this.configuration(model)
    const contextWindow = this.resident?.alias === model
      ? this.resident.configuration.load.contextWindow ?? this.options.contextWindow
      : requested.load.contextWindow ?? this.options.contextWindow
    return { provider, id: entry.id, name: entry.name, inputModalities: ['text'], context: { contextWindow } }
  }

  /** Verify the installed runtime can actually load these local weights before selecting them.
   * @param model Verified library model identifier.
   * @returns Fulfillment after native loading and unloading succeed.
   */
  async activate(model: string): Promise<void> {
    const iterator = this.runExclusive(model, async function* () {})
    for await (const _chunk of iterator) { /* Activation produces no conversation output. */ }
  }

  override stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    return this.runExclusive(options.model, (sdk, modelId) => this.generate(sdk, modelId, options), options.signal)
  }

  private async * runExclusive(
    model: string,
    action: (sdk: QvacSdk, modelId: string) => AsyncIterable<StreamChunk>,
    signal?: AbortSignal,
  ): AsyncIterable<StreamChunk> {
    const previous = this.queue
    let release: () => void = () => undefined
    this.queue = new Promise<void>((resolveQueue) => { release = resolveQueue })
    await previous
    let sdk: QvacSdk | undefined
    let loaded: string | undefined
    try {
      signal?.throwIfAborted()
      sdk = await (this.sdk ??= this.load().catch((error) => { this.sdk = undefined; throw error }))
      signal?.throwIfAborted()
      if (this.resident?.alias === model) {
        const state = await this.inspectResident(sdk)
        if (state.state !== 'ready' || !this.resident) throw new Error(state.error ?? 'The QVAC model is no longer loaded. Press Load again.')
        await this.verify(model)
        loaded = this.resident.modelId
      } else {
        await this.releaseResident(sdk)
        loaded = (await this.loadVerified(sdk, model, signal)).modelId
      }
      signal?.throwIfAborted()
      yield* action(sdk, loaded)
    } finally {
      try { if (loaded !== undefined && sdk !== undefined && loaded !== this.resident?.modelId) await sdk.unloadModel({ modelId: loaded }) }
      finally { release() }
    }
  }

  private async * generate(sdk: QvacSdk, modelId: string, options: GenerateOptions): AsyncIterable<StreamChunk> {
    if (options.stop !== undefined || options.reasoningEffort !== undefined) throw new LlmError('QVAC does not expose this request option through the local bridge.', 'UNSUPPORTED_OPTION')
    const names = new Map<string, string>()
    const history: Record<string, unknown>[] = []
    if (options.system) history.push({ role: 'system', content: options.system })
    for (const message of options.messages) {
      const toolCalls: { id: string; name: string; arguments: Record<string, unknown> }[] = []
      let content = ''
      for (const block of message.content) {
        if (block.type === 'text') content += block.text
        else if (block.type === 'tool-call') {
          const args: unknown = JSON.parse(block.arguments)
          if (typeof args !== 'object' || args === null || Array.isArray(args)) throw new LlmError('Tool arguments must be a JSON object.', 'INVALID_REQUEST')
          toolCalls.push({ id: String(block.id), name: block.name, arguments: args as Record<string, unknown> })
          names.set(String(block.id), block.name)
        } else if (block.type === 'reasoning') { /* Reasoning is not replayed as visible text. */ }
        else throw new LlmError(`QVAC local bridge does not support ${block.type} input.`, 'UNSUPPORTED_CONTENT')
      }
      history.push({ role: message.role === 'developer' ? 'system' : message.role, content,
        ...toolCalls.length ? { toolCalls } : {},
        ...message.role === 'tool' ? { toolCallId: String(message.toolCallId), toolName: names.get(String(message.toolCallId)) ?? 'unknown' } : {},
      })
    }
    const { generation } = await this.configuration(options.model)
    const temperature = options.temperature ?? generation.temperature
    const residentContext = this.resident?.configuration.load.contextWindow ?? this.options.contextWindow
    const outputLimit = this.resident?.alias === options.model
      ? Math.min(generation.maxTokens ?? Math.floor(residentContext / 2), Math.floor(residentContext / 2))
      : generation.maxTokens ?? Math.floor(this.options.contextWindow / 2)
    const run = sdk.completion({ modelId, history, stream: true, captureThinking: true,
      tools: (options.tools ?? []).map(tool => ({ type: 'function', name: tool.name, description: tool.description, parameters: tool.parameters })),
      generationParams: {
        predict: Math.min(options.maxTokens ?? outputLimit, outputLimit),
        ...(temperature === undefined ? {} : { temp: temperature }),
        ...(generation.topP === undefined ? {} : { top_p: generation.topP }),
      },
    })
    // Observe rejection immediately even if the ordered event iterator fails first.
    void run.final.catch(() => {})
    const cancel = (): void => { void sdk.cancel({ requestId: run.requestId }).catch(() => {}) }
    options.signal?.addEventListener('abort', cancel, { once: true })
    if (options.signal?.aborted) cancel()
    let index = 0
    let active: { index: number; type: 'text' | 'reasoning'; text: string } | undefined
    const closeBlock = (): StreamChunk[] => {
      if (!active) return []
      const chunk: StreamChunk = { type: 'block-end', index: active.index, block: active.type === 'text' ? { type: 'text', text: active.text } : { type: 'reasoning', text: active.text } }
      active = undefined
      return [chunk]
    }
    let calls = false
    let completed = false
    try {
      for await (const event of run.events) {
        options.signal?.throwIfAborted()
        if ((event['type'] === 'contentDelta' || event['type'] === 'thinkingDelta') && typeof event['text'] === 'string') {
          const reasoning = event['type'] === 'thinkingDelta'
          const type = reasoning ? 'reasoning' : 'text'
          if (active?.type !== type) {
            yield* closeBlock()
            active = { index: index++, type, text: '' }
            yield { type: 'block-start', index: active.index, blockType: type }
          }
          active.text += event['text']
          yield { type: reasoning ? 'reasoning-delta' : 'text-delta', index: active.index, text: event['text'] }
        } else if (event['type'] === 'toolCall') {
          yield* closeBlock()
          const call = event['call'] as { id: string; name: string; arguments: Record<string, unknown> }
          if (!call || typeof call.id !== 'string' || typeof call.name !== 'string' || typeof call.arguments !== 'object' || call.arguments === null) throw new LlmError('QVAC emitted an invalid tool call.', 'INVALID_RESPONSE')
          calls = true
          yield { type: 'block-start', index, blockType: 'tool-call' }
          yield { type: 'block-end', index: index++, block: { type: 'tool-call', id: ToolCallId(call.id), name: call.name, arguments: JSON.stringify(call.arguments) } }
        } else if (event['type'] === 'completionStats') {
          const stats = event['stats'] as { promptTokens?: number; generatedTokens?: number }
          const promptTokens = stats?.promptTokens
          const generatedTokens = stats?.generatedTokens
          if (typeof promptTokens === 'number' && typeof generatedTokens === 'number'
            && Number.isInteger(promptTokens) && Number.isInteger(generatedTokens) && promptTokens >= 0 && generatedTokens >= 0) {
            yield { type: 'usage', usage: { inputTokens: promptTokens, outputTokens: generatedTokens } }
          }
        } else if (event['type'] === 'toolError') throw new LlmError('QVAC emitted a malformed tool call.', 'INVALID_RESPONSE')
        else if (event['type'] === 'completionDone' && event['stopReason'] === 'error') throw new LlmError('QVAC generation failed.', 'UNKNOWN')
      }
      const final = await run.final
      options.signal?.throwIfAborted()
      if (final.toolErrors?.length) throw new LlmError('QVAC could not validate the generated tool call.', 'INVALID_RESPONSE')
      yield* closeBlock()
      completed = true
      yield { type: 'finish', reason: final.stopReason === 'cancelled' ? { kind: 'aborted', failure: { code: 'ABORTED', message: 'QVAC generation cancelled.' } } : { kind: calls ? 'tool-calls' : final.stopReason === 'length' ? 'max-tokens' : 'stop' } }
    } finally {
      options.signal?.removeEventListener('abort', cancel)
      if (!completed) await sdk.cancel({ requestId: run.requestId }).catch(() => {})
      await run.final.catch(() => {})
    }
  }

  /** Close the owned native worker after queued operations settle.
   * @returns Fulfillment after the native worker closes.
   */
  async dispose(): Promise<void> {
    await this.queue
    if (this.sdk) {
      const sdk = await this.sdk
      await this.releaseResident(sdk)
      await sdk.close()
    }
  }
}
