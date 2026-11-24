/** One DeepSeek Harness SDK runtime: launch, handshake and a single prompt turn folded into text, usage and outcome. */
import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { RpcProcess } from './jsonrpc.ts'

/** How to start a runtime. Every path is absolute so a run never depends on the caller's directory. */
export interface DshLaunch {
  /** Node executable that runs the dsh entry. */
  readonly nodePath: string
  /** Extra Node arguments before the entry, for example a TypeScript loader for a source checkout. */
  readonly nodeArgs?: readonly string[]
  /** The dsh entry file (`bin.js` of an installed or built DeepSeek Harness). */
  readonly dshBin: string
  /** Profile to boot; `sdk` serves the JSON-RPC protocol. */
  readonly profile?: string
  /** Ordered Cordis patch files applied over the profile, lowest priority first. */
  readonly patches?: readonly string[]
  /** Isolated Harness home; never the user's own. */
  readonly dshHome: string
  /** Complete child environment apart from DSH_HOME; defaults to the caller's. */
  readonly env?: NodeJS.ProcessEnv
}

export interface DshRoute {
  readonly provider: string
  readonly model: string
  readonly maxTokens?: number
}

export interface DshTurn {
  readonly sessionId: string
  /** Concatenated text of the last assistant message; empty when the model produced none. */
  readonly finalResponse: string
  /** `turn/end` reason kind, or null when the turn never reported an end. */
  readonly finishReason: string | null
  readonly modelCalls: number
  readonly inputTokens: number
  readonly outputTokens: number
  /** Every assistant message carried well-formed usage. */
  readonly usageComplete: boolean
}

export interface DshTimeouts {
  readonly initializeMs?: number
  readonly requestMs?: number
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

/** A started runtime bound to one workspace directory and one model route. */
export class DshSdkRuntime {
  private constructor(private readonly rpc: RpcProcess, readonly serverVersion: string, private readonly requestMs: number) {}

  /**
   * Start the runtime and complete the `initialize` handshake.
   * @param launch Absolute launch description.
   * @param cwd Workspace directory recorded on every session this runtime creates.
   * @param route Provider and model every session runs on; the runtime validates it.
   */
  static async start(launch: DshLaunch, cwd: string, route: DshRoute, timeouts: DshTimeouts = {}): Promise<DshSdkRuntime> {
    for (const path of [launch.nodePath, launch.dshBin, launch.dshHome, cwd, ...(launch.patches ?? [])]) {
      if (!isAbsolute(path)) throw new Error(`dsh-sdk: path must be absolute: ${path}`)
    }
    const rpc = new RpcProcess({
      command: launch.nodePath,
      args: [
        ...(launch.nodeArgs ?? []), launch.dshBin, '--profile', launch.profile ?? 'sdk',
        ...(launch.patches ?? []).flatMap(path => ['--patch', path]),
      ],
      cwd,
      env: { ...(launch.env ?? process.env), DSH_HOME: launch.dshHome },
    })
    return this.connect(rpc, cwd, route, timeouts)
  }

  /** Initialize a caller-owned stdio process and take ownership of it. */
  static async connect(rpc: RpcProcess, cwd: string, route: DshRoute, timeouts: DshTimeouts = {}, signal?: AbortSignal): Promise<DshSdkRuntime> {
    try {
      const result = record(await rpc.request('initialize', {
        cwd, provider: route.provider, model: route.model,
        ...(route.maxTokens === undefined ? {} : { maxTokens: route.maxTokens }),
      }, timeouts.initializeMs ?? 60_000, signal))
      const version = record(result?.serverInfo)?.version
      if (record(result?.serverInfo)?.name !== 'deepseek-harness-sdk-runtime' || typeof version !== 'string' || !version) {
        throw new Error('dsh-sdk: invalid server identity')
      }
      return new DshSdkRuntime(rpc, version, timeouts.requestMs ?? 30_000)
    } catch (error) {
      await rpc.close()
      throw error
    }
  }

  /**
   * Run one user turn on a fresh session and wait until the whole agent is idle again.
   * @param text Prompt sent verbatim as the user message.
   * @param signal Aborting stops waiting; the caller then closes the runtime.
   */
  async prompt(text: string, signal: AbortSignal): Promise<DshTurn> {
    const sessionId = randomUUID()
    const queued = record(await this.rpc.request('session/prompt', {
      sessionId, contentBlocks: [{ type: 'text', text }],
    }, this.requestMs, signal))
    const messageId = queued?.messageId
    if (typeof messageId !== 'string') throw new Error('dsh-sdk: session/prompt returned no message id')
    let accepted = false, finalResponse = '', finishReason: string | null = null
    let modelCalls = 0, inputTokens = 0, outputTokens = 0, usageComplete = true
    while (true) {
      const { method, params } = await this.rpc.next(signal)
      const body = record(params)
      if (body?.sessionId !== sessionId) continue
      if (method === 'session.status') {
        if (accepted && body.status === 'idle') break
        continue
      }
      if (method !== 'session.event') continue
      const event = record(body.event), data = record(event?.data)
      if (!accepted && event?.type !== 'agent/inbox/spliced') continue
      if (event?.type === 'agent/inbox/spliced') {
        const inserted = data?.inserted
        if (Array.isArray(inserted) && inserted.some(message => record(message)?.id === messageId)) accepted = true
      } else if (event?.type === 'assistant/message') {
        modelCalls++
        const content = record(data?.message)?.content
        finalResponse = Array.isArray(content)
          ? content.map(block => record(block)).filter(block => block?.type === 'text').map(block => String(block?.text ?? '')).join('')
          : ''
        const usage = record(data?.usage)
        const input = count(usage?.inputTokens), output = count(usage?.outputTokens)
        const cacheRead = usage?.cacheReadTokens === undefined ? 0 : count(usage.cacheReadTokens)
        const cacheWrite = usage?.cacheWriteTokens === undefined ? 0 : count(usage.cacheWriteTokens)
        if (input === undefined || output === undefined || cacheRead === undefined || cacheWrite === undefined) usageComplete = false
        else {
          inputTokens += input + cacheRead + cacheWrite
          outputTokens += output
        }
      } else if (event?.type === 'llm/retry-started') {
        usageComplete = false
      } else if (event?.type === 'turn/end') {
        const kind = record(data?.reason)?.kind
        finishReason = typeof kind === 'string' ? kind : null
      }
    }
    if (finishReason !== 'completed') throw new Error(`dsh-sdk: turn did not complete (${finishReason ?? 'missing reason'})`)
    return { sessionId, finalResponse, finishReason, modelCalls, inputTokens, outputTokens, usageComplete }
  }

  close(): Promise<void> {
    return this.rpc.close()
  }
}
