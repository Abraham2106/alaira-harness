/** One DeepSeek Harness SDK runtime: launch, handshake and a single prompt turn folded into text, usage and outcome. */
import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import type { ModelAttemptEvidence, ModelMeteringEvidence, TurnClosureEvidence } from '../../tasks/ports.ts'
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
  readonly closure: TurnClosureEvidence
  readonly metering: ModelMeteringEvidence
  readonly modelCalls: number
  readonly inputTokens: number
  readonly outputTokens: number
  /** At least one call was observed; every call was metered and no interruption or retry was reported. */
  readonly usageComplete: boolean
  /**
   * Set when the input-token budget stopped the turn before its next model call. A runtime-enforced stop closes the
   * runtime; a host-enforced one ends the turn in the host, so the session stays auditable.
   */
  readonly budgetStop?: typeof TASK_TOKEN_BUDGET_STOP
}

/** Distinct stop reason of a turn ended by its per-task input-token budget. */
export const TASK_TOKEN_BUDGET_STOP = 'task-token-budget'

export interface DshTurnLimits {
  /** Cumulative metered input tokens after which the turn is stopped before its next model call. */
  readonly inputTokenBudget?: number
  /**
   * The audited host enforces the budget itself: it cancels the turn before dispatching the next request, with hook
   * reason {@link TASK_TOKEN_BUDGET_STOP}. The runtime then only observes; a call that starts after the budget was
   * passed means the host did not enforce it, and the turn fails.
   */
  readonly enforcedByHost?: boolean
}

export class DshTurnError extends Error {
  constructor(reason: string | null, readonly closure: TurnClosureEvidence) {
    super(`dsh-sdk: turn did not complete (${reason ?? 'missing reason'})`)
  }
}

/** Content-free audit readback; only a caller that pins the deployment may use it as evidence. */
export interface DshPolicyAudit {
  readonly state: 'complete' | 'incomplete'
  readonly violations: number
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

function lastStreamChunk(stream: unknown, type: string): Record<string, unknown> | undefined {
  if (!Array.isArray(stream)) return undefined
  for (let index = stream.length - 1; index >= 0; index--) {
    const item = record(stream[index])
    const chunk = item?.type === 'chunk' ? record(item.chunk) : undefined
    if (chunk?.type === type) return chunk
  }
  return undefined
}

function requestedToolCount(content: unknown, stream: unknown): number | null {
  if (Array.isArray(content)) return content.filter(block => record(block)?.type === 'tool-call').length
  if (!Array.isArray(stream)) return null
  const indices = new Set<number>()
  for (const value of stream) {
    const item = record(value)
    const chunk = item?.type === 'chunk' ? record(item.chunk) : undefined
    const index = count(item?.type === 'tool-call-chunks' ? item.index
      : chunk?.type === 'block-start' && chunk.blockType === 'tool-call' ? chunk.index : undefined)
    if (index !== undefined) indices.add(index)
  }
  return indices.size
}

const turnEndReasons = new Set(['completed', 'aborted', 'blocked', 'error', 'max-tokens', 'interrupted', 'forked'])

function attemptEvidence(data: Record<string, unknown> | undefined, state: ModelAttemptEvidence['state']) {
  // SDK usage records are snapshots. Prefer the assembled usage, else use only the last sample.
  const usage = record(data?.usage) ?? record(lastStreamChunk(data?.stream, 'usage')?.usage)
  const finish = record(lastStreamChunk(data?.stream, 'finish')?.reason)?.kind
  const sample: ModelAttemptEvidence = {
    state, turn: count(data?.turn) ?? null, step: count(data?.step) ?? null,
    finishReason: finish === 'stop' || finish === 'tool-calls' || finish === 'max-tokens' ||
      finish === 'aborted' || finish === 'error' ? finish : null,
    generationId: null,
    uncachedInputTokens: count(usage?.inputTokens) ?? null, outputTokens: count(usage?.outputTokens) ?? null,
    cacheReadTokens: count(usage?.cacheReadTokens) ?? null, cacheWriteTokens: count(usage?.cacheWriteTokens) ?? null,
    reportedTotalTokens: count(usage?.totalTokens) ?? null,
  }
  const input = (sample.uncachedInputTokens ?? 0) + (sample.cacheReadTokens ?? 0) + (sample.cacheWriteTokens ?? 0)
  const output = sample.outputTokens ?? 0
  const complete = state === 'committed' && finish !== 'aborted' && finish !== 'error' && finish !== 'max-tokens' && sample.uncachedInputTokens !== null && sample.outputTokens !== null &&
    (usage?.cacheReadTokens === undefined || sample.cacheReadTokens !== null) &&
    (usage?.cacheWriteTokens === undefined || sample.cacheWriteTokens !== null) &&
    (usage?.totalTokens === undefined || sample.reportedTotalTokens === input + output)
  return { sample, input, output, complete }
}

/** A started runtime bound to one workspace directory and one model route. */
export class DshSdkRuntime {
  private lastCompletedSession: string | undefined
  private constructor(private readonly rpc: RpcProcess, readonly serverVersion: string, private readonly requestMs: number) {}

  /**
   * Start the runtime and complete the `initialize` handshake.
   * @param launch Absolute launch description.
   * @param cwd Workspace directory recorded on every session this runtime creates.
   * @param route Provider and model every session runs on; the runtime validates it.
   */
  static async start(launch: DshLaunch, cwd: string, route: DshRoute, timeouts: DshTimeouts = {}, signal?: AbortSignal): Promise<DshSdkRuntime> {
    for (const path of [launch.nodePath, launch.dshBin, launch.dshHome, cwd, ...(launch.patches ?? [])]) {
      if (!isAbsolute(path)) throw new Error(`dsh-sdk: path must be absolute: ${path}`)
    }
    signal?.throwIfAborted()
    const rpc = new RpcProcess({
      command: launch.nodePath,
      args: [
        ...(launch.nodeArgs ?? []), launch.dshBin, '--profile', launch.profile ?? 'sdk',
        ...(launch.patches ?? []).flatMap(path => ['--patch', path]),
      ],
      cwd,
      env: { ...(launch.env ?? process.env), DSH_HOME: launch.dshHome },
    })
    return this.connect(rpc, cwd, route, timeouts, signal)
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
   * @param onUsage Lower bound of tokens and model calls observed so far; may precede a turn failure.
   * @param limits A runtime-enforced budget stop closes this runtime at once, before the agent can start another model
   *   call, and returns the partial turn with `budgetStop`; that session never becomes auditable. A host-enforced stop
   *   returns the same partial turn after the host ended it, and the session can be audited.
   */
  async prompt(
    text: string, signal: AbortSignal, onUsage?: (total: number, modelCalls: number, metering: ModelMeteringEvidence) => void,
    limits: DshTurnLimits = {},
  ): Promise<DshTurn> {
    const budget = limits.inputTokenBudget
    if (budget !== undefined && (!Number.isSafeInteger(budget) || budget < 1)) throw new Error('dsh-sdk: invalid input-token budget')
    const hostBudget = limits.enforcedByHost === true ? budget : undefined
    this.lastCompletedSession = undefined
    const sessionId = randomUUID()
    const queued = record(await this.rpc.request('session/prompt', {
      sessionId, contentBlocks: [{ type: 'text', text }],
    }, this.requestMs, signal))
    const messageId = queued?.messageId
    if (typeof messageId !== 'string') throw new Error('dsh-sdk: session/prompt returned no message id')
    let accepted = false, finalResponse = '', finishReason: string | null = null
    let modelCalls = 0, inputTokens = 0, outputTokens = 0, usageComplete = true
    let artifactMessageIndex: number | null = null
    let lastRequestedToolCount: number | null = null
    const attempts: ModelAttemptEvidence[] = []
    let retryEvents = 0, retriesStarted = 0
    const metering = () => ({ attempts, retryEvents, retriesStarted })
    let budgetStop = false, hostBudgetStop = false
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
      } else if (event?.type === 'assistant/message' || event?.type === 'assistant/attempt') {
        const content = record(data?.message)?.content
        if (event.type === 'assistant/message') {
          artifactMessageIndex = modelCalls
          finalResponse = Array.isArray(content)
            ? content.map(block => record(block)).filter(block => block?.type === 'text').map(block => String(block?.text ?? '')).join('')
            : ''
        }
        const state = event.type === 'assistant/attempt' ? 'uncommitted' : data?.interrupted === true ? 'interrupted' : 'committed'
        lastRequestedToolCount = requestedToolCount(state === 'committed' ? content : undefined, data?.stream)
        const observed = attemptEvidence(data, state)
        if (hostBudget !== undefined && inputTokens > hostBudget) {
          throw new Error('dsh-sdk: the audited host dispatched a model request past the input-token budget')
        }
        if (!Number.isSafeInteger(inputTokens + outputTokens + observed.input + observed.output)) {
          throw new Error('dsh-sdk: model usage exceeds safe token range')
        }
        modelCalls++
        attempts.push(observed.sample)
        inputTokens += observed.input
        outputTokens += observed.output
        usageComplete &&= observed.complete
        onUsage?.(inputTokens + outputTokens, modelCalls, metering())
        // A committed generation without tool calls ends the turn; any other one is followed by another model call.
        if (hostBudget === undefined && budget !== undefined && inputTokens > budget && !(state === 'committed' && lastRequestedToolCount === 0)) {
          budgetStop = true
          break
        }
      } else if (event?.type === 'llm/retry-started' || event?.type === 'llm/retry') {
        if (event.type === 'llm/retry-started') retriesStarted++
        else retryEvents++
        usageComplete = false
        onUsage?.(inputTokens + outputTokens, modelCalls, metering())
      } else if (event?.type === 'turn/end') {
        const reason = record(data?.reason), kind = reason?.kind, cause = record(reason?.reason)
        finishReason = typeof kind === 'string' ? kind : null
        hostBudgetStop = kind === 'aborted' && cause?.kind === 'hook' && cause.reason === TASK_TOKEN_BUDGET_STOP
      }
    }
    const closure: TurnClosureEvidence = {
      lastGeneration: {
        finishReason: attempts.at(-1)?.finishReason ?? null,
        requestedTools: lastRequestedToolCount === null ? null : lastRequestedToolCount > 0,
        requestedToolCount: lastRequestedToolCount,
      },
      turnEnd: { reason: finishReason !== null && turnEndReasons.has(finishReason) ? finishReason : null, status: null },
      artifactMessageIndex,
      laterAssistantMessageOrGeneration: artifactMessageIndex === null ? null : modelCalls > artifactMessageIndex + 1,
    }
    if (budgetStop) {
      // Stop the agent before it reaches the model again; there is no audited cancel, so the process is reaped.
      await this.rpc.close(1)
      return { sessionId, finalResponse, finishReason: null, closure, modelCalls, inputTokens, outputTokens, metering: metering(),
        usageComplete: usageComplete && modelCalls > 0, budgetStop: TASK_TOKEN_BUDGET_STOP }
    }
    if (hostBudgetStop) {
      // Only a stop this runtime asked the host for, and that its own count confirms, ends the task as a budget stop.
      if (hostBudget === undefined || !(inputTokens > hostBudget)) throw new DshTurnError(finishReason, closure)
      this.lastCompletedSession = sessionId
      return { sessionId, finalResponse, finishReason, closure, modelCalls, inputTokens, outputTokens, metering: metering(),
        usageComplete: usageComplete && modelCalls > 0, budgetStop: TASK_TOKEN_BUDGET_STOP }
    }
    if (finishReason !== 'completed') throw new DshTurnError(finishReason, closure)
    this.lastCompletedSession = sessionId
    return { sessionId, finalResponse, finishReason, closure, modelCalls, inputTokens, outputTokens, metering: metering(), usageComplete: usageComplete && modelCalls > 0 }
  }

  /**
   * Read only a content-free snapshot for the just-completed turn from an explicitly trusted deployment.
   * Unsupported or malformed responses never produce an audited zero.
   */
  async readEvaluationAudit(sessionId: string, signal: AbortSignal): Promise<DshPolicyAudit> {
    if (this.lastCompletedSession !== sessionId) throw new Error('dsh-sdk: no completed evaluation for audit')
    const response = record(await this.rpc.request('session/audit', { sessionId }, this.requestMs, signal))
    const violations = count(response?.violations)
    if (this.lastCompletedSession !== sessionId || !response || Object.keys(response).length !== 2
      || (response.state !== 'complete' && response.state !== 'incomplete') || violations === undefined) {
      throw new Error('dsh-sdk: invalid evaluation audit response')
    }
    return Object.freeze({ state: response.state, violations })
  }

  /** Always reap the process; an audited success also requires its explicit orderly shutdown receipt. */
  close(requireClean = false): Promise<void> {
    return this.rpc.close(undefined, requireClean)
  }
}
