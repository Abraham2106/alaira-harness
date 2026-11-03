/** Local llama.cpp chat transport; Harness continues to own tool execution. */
import OpenAI from 'openai'
import { LlmAdapter, LlmError, ToolCallId, projectToolUpdates } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmModelInfo, LlmResolvedModelInfo, StreamChunk, TokenUsage } from '@deepseek-ai/dsh-llm'
import type { LlamaCppLifecycle, LlamaCppEndpoint } from './llama-engine.ts'
import type { ModelDefaults } from './model-definitions.ts'
import type { ExecutionParameters } from './execution-profiles.ts'

/** A library record whose bytes the library verifies before starting inference. */
export interface LlamaModel { id: string; name: string; path: string }

/** Deployment limits shared by model metadata and the local request. */
export interface LlamaAdapterOptions { contextWindow: number; maxTokens: number; temperature: number; topP: number; thinking?: boolean;dialect?:'llamacpp'|'openai' }

/** Server-reported decode interval; excludes host queue and prompt evaluation. */
export interface NativeGenerationTiming { tokens:number;milliseconds:number;tokensPerSecond:number|null;promptMilliseconds:number|null }

type Endpoint = Awaited<ReturnType<LlamaCppLifecycle['startModel']>>
type WireMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam
type WireCall = OpenAI.Chat.Completions.ChatCompletionMessageFunctionToolCall

function client(endpoint: Endpoint): OpenAI {
  const url = new URL(endpoint.baseURL)
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.username || url.password || url.search || url.hash || !/^\/v1\/?$/.test(url.pathname) || !endpoint.apiKey) throw new LlmError('llama.cpp must expose an authenticated loopback endpoint.', 'INVALID_CONFIG')
  return new OpenAI({ baseURL: endpoint.baseURL, apiKey: endpoint.apiKey, maxRetries: 0, fetch: (input, init) => fetch(input, { ...init, redirect: 'error' }) })
}

/** Check actual local chat inference without adding synthetic text to a user's Session.
 * @param endpoint Private authenticated native server.
 * @param signal Cancellation or bounded preparation deadline.
 * @returns Fulfillment after a nonempty chat response.
 */
export async function probeLocalChat(endpoint:LlamaCppEndpoint,signal:AbortSignal):Promise<void>{
  const response=await client(endpoint).chat.completions.create({ model:endpoint.model,messages:[{ role:'user',content:'Reply with OK.' }],max_tokens:16,temperature:0,...{ chat_template_kwargs:{ enable_thinking:false } } },{ signal })
  if(!response.choices[0]?.message.content?.trim())throw new LlmError('The native model did not produce a chat response.','INVALID_RESPONSE')
}

function messages(options: GenerateOptions): { messages: WireMessage[]; tools: GenerateOptions['tools'] } {
  const projected = projectToolUpdates(options.messages, options.tools, undefined, options.toolHistory)
  const result: WireMessage[] = []
  if (options.system) result.push({ role: 'system', content: options.system })
  for (const message of projected.messages) {
    let content = ''
    const calls: WireCall[] = []
    for (const block of message.content) {
      if (block.type === 'text') content += block.text
      else if (block.type === 'reasoning') { /* Prior internal reasoning is not replayed as visible text. */ }
      else if (block.type === 'tool-call') {
        if (message.role !== 'assistant') throw new LlmError('Tool calls must belong to an assistant message.', 'INVALID_REQUEST')
        const args: unknown = JSON.parse(block.arguments)
        if (!args || typeof args !== 'object' || Array.isArray(args)) throw new LlmError('Tool arguments must be a JSON object.', 'INVALID_REQUEST')
        calls.push({ id: String(block.id), type: 'function', function: { name: block.name, arguments: block.arguments } })
      } else throw new LlmError(`The llama.cpp chat bridge does not support ${block.type} input.`, 'UNSUPPORTED_CONTENT')
    }
    if (message.role === 'tool') result.push({ role: 'tool', content, tool_call_id: String(message.toolCallId) })
    else if (message.role === 'assistant') result.push({ role: 'assistant', content: content || null, ...(calls.length ? { tool_calls: calls } : {}) })
    else result.push({ role: message.role === 'developer' ? 'system' : message.role, content })
  }
  return { messages: result, tools: projected.tools ? [...projected.tools] : undefined }
}

/** Reopen the selected local model on demand, including after a Harness restart. */
export class LlamaCppAdapter extends LlmAdapter {
  private readonly dialect:'llamacpp'|'openai'
  private queue: Promise<void> = Promise.resolve()
  private readonly controllers = new Set<AbortController>()
  private closed = false
  private preparing: { model: string; operation: Promise<void>; controller: AbortController } | undefined
  private preparationError: string | undefined

  /** Background preload failures are visible in the local engine status. */
  get preloadError(): string | undefined { return this.preparationError }

  constructor(private readonly models: () => readonly LlamaModel[], private readonly verify: (id: string) => Promise<LlamaModel>, private readonly runtime: Pick<LlamaCppLifecycle, 'startModel'>, private readonly options: LlamaAdapterOptions, private readonly admit?: (options: GenerateOptions) => Promise<void>,private readonly profile?: (id:string)=>Promise<{ contextWindow:number;maxTokens:number;generation?:ModelDefaults['generation'] }>,private readonly onRequest?:(options:GenerateOptions,parameters:ExecutionParameters,tools:GenerateOptions['tools'])=>void,private readonly onNativeTiming?:(options:GenerateOptions,timing:NativeGenerationTiming)=>void) {
    super()
    this.dialect=options.dialect??'llamacpp'
    if (!Number.isInteger(options.contextWindow) || options.contextWindow < 256 || options.contextWindow > 131072 || !Number.isInteger(options.maxTokens) || options.maxTokens < 1 || options.maxTokens >= options.contextWindow || !Number.isFinite(options.temperature) || options.temperature < 0 || options.temperature > 2 || !Number.isFinite(options.topP) || options.topP <= 0 || options.topP > 1) throw new RangeError('Invalid llama.cpp context or sampling settings.')
  }

  override providerInfo(provider: string) { return { id: provider, name: 'llama.cpp local' } }

  override async listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    return this.models().map(model => ({ provider, id: model.id, name: model.name, inputModalities: ['text'] }))
  }

  override async resolveModel(provider: string, id: string): Promise<LlmResolvedModelInfo> {
    const model = this.models().find(entry => entry.id === id)
    if (!model) throw new LlmError('The selected GGUF is no longer registered in the local library.', 'UNKNOWN_MODEL')
    const profile=this.profile?await this.profile(id):this.options
    return { provider, id, name: model.name, inputModalities: ['text'], context: { contextWindow: profile.contextWindow }, defaultMaxTokens: profile.maxTokens }
  }

  /** Preload or wake a chat's model without generating text or evicting a ready prompt cache.
   * @param model Registered library model id selected by the opened chat.
   * @returns Fulfillment when ready or superseded by another chat; consecutive opens of the same chat join preparation.
   */
  prepare(model: string): Promise<void> {
    const pending = this.preparing
    if (pending?.model === model) return pending.operation
    pending?.controller.abort()
    const controller = new AbortController()
    const operation = (async () => {
      try {
        for await (const _chunk of this.exclusive(model, async function* () {}, controller.signal)) {
          /* Loading has no conversation output. */
        }
        if (!controller.signal.aborted) this.preparationError = undefined
      } catch (error) {
        if (!controller.signal.aborted) { this.preparationError = error instanceof Error ? error.message : String(error); throw error }
      } finally { if (this.preparing?.controller === controller) this.preparing = undefined }
    })()
    this.preparing = { model, operation, controller }
    return operation
  }

  /** Supersede only a matching background preparation; active responses remain untouched.
   * @param model Alias explicitly unloaded by a chat.
   */
  cancelPreparation(model: string): void {
    if (this.preparing?.model !== model) return
    this.preparing.controller.abort()
    this.preparing = undefined
  }

  /** Load and test a short chat response before the selection owner saves a default.
   * @param model Registered library model id.
   * @returns Fulfillment after the model produces a nonempty response.
   */
  async activate(model: string): Promise<void> {
    const run = this.exclusive(model, async function* (endpoint, signal) {
      await probeLocalChat(endpoint,signal)
    })
    for await (const _chunk of run) { /* The activation probe is not conversation output. */ }
  }

  override stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    return this.exclusive(
      options.model,
      (endpoint, signal) => this.generate(endpoint, options, signal),
      options.signal,
      () => this.admit?.(options),
    )
  }

  /** Serialize unloading and settings changes after already active generations.
   * @param action Native operation that must not overlap model generation.
   * @returns The operation result after it owns the adapter queue.
   */
  async control<T>(action: () => Promise<T>): Promise<T> {
    if (this.closed) throw new LlmError('The local chat adapter is shutting down.', 'ABORTED')
    const previous = this.queue
    let release!: () => void
    const slot = new Promise<void>((resolve) => { release = resolve })
    this.queue = previous.then(() => slot)
    await previous
    try { if (this.closed) throw new LlmError('The local chat adapter is shutting down.', 'ABORTED'); return await action() }
    finally { release() }
  }

  /** Keep another local engine's streamed generation on the shared model-memory queue.
   * @param action Existing engine stream, including its admission check.
   * @returns Original chunks while holding exclusive local memory ownership.
   */
  async *controlStream(action:()=>AsyncIterable<StreamChunk>):AsyncIterable<StreamChunk>{
    if(this.closed)throw new LlmError('The local chat adapter is shutting down.','ABORTED')
    const previous=this.queue
    let release!:()=>void
    const slot=new Promise<void>((resolve)=>{release=resolve})
    this.queue=previous.then(()=>slot)
    await previous
    try{if(this.closed)throw new LlmError('The local chat adapter is shutting down.','ABORTED');yield* action()}
    finally{release()}
  }

  private async * exclusive(
    model: string,
    action: (endpoint: Endpoint, signal: AbortSignal) => AsyncIterable<StreamChunk>,
    signal?: AbortSignal,
    admit?: () => Promise<void> | undefined,
  ): AsyncIterable<StreamChunk> {
    if (this.closed) throw new LlmError('The local chat adapter is shutting down.', 'ABORTED')
    const previous = this.queue
    let release!: () => void
    const slot = new Promise<void>((resolve) => { release = resolve })
    this.queue = previous.then(() => slot)
    const controller = new AbortController()
    const abort = () => controller.abort(signal?.reason)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    this.controllers.add(controller)
    try {
      await this.waitForTurn(previous, controller.signal)
      controller.signal.throwIfAborted()
      await admit?.()
      controller.signal.throwIfAborted()
      const entry = await this.verify(model)
      controller.signal.throwIfAborted()
      const endpoint = await this.runtime.startModel(entry)
      controller.signal.throwIfAborted()
      yield* action(endpoint, controller.signal)
    } catch (error) {
      if (controller.signal.aborted) throw new LlmError('Local generation cancelled.', 'ABORTED', { cause: error })
      if (error instanceof LlmError) throw error
      throw new LlmError(error instanceof Error ? error.message : String(error), 'PROVIDER_ERROR', { cause: error, ...(error instanceof OpenAI.APIError && error.status ? { status: error.status } : {}) })
    } finally {
      controller.abort()
      this.controllers.delete(controller)
      signal?.removeEventListener('abort', abort)
      release()
    }
  }

  private async waitForTurn(previous: Promise<void>, signal: AbortSignal): Promise<void> {
    let abort!: () => void
    const cancelled = new Promise<never>((_resolve, reject) => { abort = () => reject(signal.reason); signal.addEventListener('abort', abort, { once: true }); if (signal.aborted) abort() })
    try { await Promise.race([previous, cancelled]) } finally { signal.removeEventListener('abort', abort) }
  }

  private async * generate(endpoint: Endpoint, options: GenerateOptions, signal: AbortSignal): AsyncIterable<StreamChunk> {
    if (options.reasoningEffort !== undefined) throw new LlmError('This local route controls reasoning through its configured chat template.', 'UNSUPPORTED_OPTION')
    const projected = messages(options)
    const profile=this.profile?await this.profile(options.model):{ ...this.options,generation:undefined }
    const parameters:ExecutionParameters={
      maxTokens:Math.min(options.maxTokens??profile.maxTokens,profile.maxTokens),
      temperature:options.temperature??profile.generation?.temperature??this.options.temperature,
      topP:profile.generation?.topP??this.options.topP,
      thinking:(profile.generation?.thinking??this.options.thinking)===true,
    }
    const request: OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming & {
      chat_template_kwargs?: { enable_thinking: boolean }
      cache_prompt?: boolean
    } = {
      model: endpoint.model, messages: projected.messages, stream: true, stream_options: { include_usage: true },
      max_tokens:parameters.maxTokens,temperature:parameters.temperature,top_p:parameters.topP,
      ...(this.dialect==='llamacpp'?{ chat_template_kwargs:{ enable_thinking:parameters.thinking },cache_prompt:true }:{}),
      ...(options.stop ? { stop: options.stop } : {}),
      ...(projected.tools?.length ? { tools: projected.tools.map(tool => ({ type: 'function' as const, function: { name: tool.name, description: tool.description, parameters: tool.parameters } })) } : {}),
    }
    this.onRequest?.(options,parameters,projected.tools)
    const run = await client(endpoint).chat.completions.create(request, { signal })
    let nextIndex = 0
    let active: { index: number; type: 'text' | 'reasoning'; text: string } | undefined
    const calls = new Map<number, { index: number; id: string; name: string; arguments: string; started: boolean }>()
    let finish: string | undefined
    let usage: TokenUsage | undefined
    const close = (): StreamChunk[] => {
      if (!active) return []
      const block = { type: active.type, text: active.text }
      const chunk: StreamChunk = { type: 'block-end', index: active.index, block }
      active = undefined
      return [chunk]
    }
    try {
      for await (const chunk of run) {
        signal.throwIfAborted()
        if(this.dialect==='llamacpp'){
          const timing:unknown=Reflect.get(chunk,'timings')
          if(timing&&typeof timing==='object'){
            const row=timing as Record<string,unknown>,tokens=row['predicted_n'],milliseconds=row['predicted_ms'],prompt=row['prompt_ms']
            if(typeof tokens==='number'&&Number.isSafeInteger(tokens)&&tokens>=0&&typeof milliseconds==='number'&&Number.isFinite(milliseconds)&&milliseconds>=0)this.onNativeTiming?.(options,{ tokens,milliseconds,tokensPerSecond:milliseconds>0?tokens/(milliseconds/1000):null,promptMilliseconds:typeof prompt==='number'&&Number.isFinite(prompt)&&prompt>=0?prompt:null })
          }
        }
        if (chunk.usage) {
          const cached = chunk.usage.prompt_tokens_details?.cached_tokens
          if (cached !== undefined && (!Number.isInteger(cached) || cached < 0 || cached > chunk.usage.prompt_tokens)) throw new LlmError('Invalid local prompt cache usage.', 'INVALID_RESPONSE')
          usage = {
            inputTokens: chunk.usage.prompt_tokens - (cached ?? 0),
            outputTokens: chunk.usage.completion_tokens,
            ...(cached === undefined ? {} : { cacheReadTokens: cached }),
          }
        }
        for (const choice of chunk.choices) {
          if (choice.index !== 0) throw new LlmError('The local server returned an unexpected completion choice.', 'INVALID_RESPONSE')
          if (choice.finish_reason) finish = choice.finish_reason
          const delta = choice.delta
          const reasoning = Reflect.get(delta, 'reasoning_content')
          const parts: { type: 'text' | 'reasoning'; text: unknown }[] = [{ type: 'reasoning', text: reasoning }, { type: 'text', text: delta.content }]
          for (const part of parts) if (typeof part.text === 'string' && part.text.length) {
            if (active?.type !== part.type) { yield* close(); active = { index: nextIndex++, type: part.type, text: '' }; yield { type: 'block-start', index: active.index, blockType: part.type } }
            active.text += part.text
            yield { type: part.type === 'text' ? 'text-delta' : 'reasoning-delta', index: active.index, text: part.text }
          }
          for (const deltaCall of delta.tool_calls ?? []) {
            yield* close()
            if (!Number.isInteger(deltaCall.index) || deltaCall.index < 0 || deltaCall.index > 127 || deltaCall.type && deltaCall.type !== 'function') throw new LlmError('The local server returned an invalid tool call.', 'INVALID_RESPONSE')
            let call = calls.get(deltaCall.index)
            if (!call) { call = { index: nextIndex++, id: '', name: '', arguments: '', started: false }; calls.set(deltaCall.index, call) }
            if (deltaCall.id) { if (call.id && call.id !== deltaCall.id) throw new LlmError('A streamed tool call changed its id.', 'INVALID_RESPONSE'); call.id = deltaCall.id }
            if (deltaCall.function?.name) call.name += deltaCall.function.name
            const args = deltaCall.function?.arguments ?? ''
            call.arguments += args
            if (call.id && !call.started) { call.started = true; yield { type: 'block-start', index: call.index, blockType: 'tool-call' } }
            if (call.started) yield { type: 'tool-call-delta', index: call.index, id: ToolCallId(call.id), ...(call.name ? { name: call.name } : {}), argumentsDelta: args }
          }
        }
      }
      if (!finish) throw new LlmError('The local completion ended before its finish marker.', 'INVALID_RESPONSE')
      if (finish !== 'stop' && finish !== 'length' && finish !== 'tool_calls') throw new LlmError(`The local server stopped generation with ${finish}.`, 'PROVIDER_ERROR')
      yield* close()
      const ids = new Set<string>()
      for (const call of calls.values()) {
        if (!call.started || !call.id || !call.name || ids.has(call.id) || finish === 'length') throw new LlmError('The local server returned an incomplete tool call.', 'INVALID_RESPONSE')
        const args: unknown = JSON.parse(call.arguments)
        if (!args || typeof args !== 'object' || Array.isArray(args)) throw new LlmError('The local server returned non-object tool arguments.', 'INVALID_RESPONSE')
        ids.add(call.id)
        yield { type: 'block-end', index: call.index, block: { type: 'tool-call', id: ToolCallId(call.id), name: call.name, arguments: call.arguments } }
      }
      if (finish === 'tool_calls' && calls.size === 0) throw new LlmError('The local server reported tool calls without a call.', 'INVALID_RESPONSE')
      if (usage) yield { type: 'usage', usage }
      yield { type: 'finish', reason: { kind: calls.size ? 'tool-calls' : finish === 'length' ? 'max-tokens' : 'stop' } }
    } finally { run.controller.abort() }
  }

  /** Abort this adapter's requests and settle its model-switch queue. */
  async dispose(): Promise<void> { this.closed = true; for (const controller of this.controllers) controller.abort(); await this.queue }
}
