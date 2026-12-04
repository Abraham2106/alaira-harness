import { hashValue } from '../../tasks/canonical.ts'
import type { ModelTokenCost } from '../../tasks/ports.ts'
import type { JudgePort, JudgeReply, JudgeRequest } from '../../evals/ports.ts'
import { JUDGE_PROMPT_VERSION, JUDGE_SCHEMA, buildJudgeMessages, parseVerdict } from '../../evals/judge-prompt.ts'
import { completeLoopback, loopbackBaseUrl } from '../loopback-eval/client.ts'

const schema = JUDGE_SCHEMA
const settings = { temperature: 0, max_tokens: 1024, stream: false }
const noUsage: ModelTokenCost = { unit: 'tokens', total: 0, modelCalls: 0, complete: false }

export class LoopbackJudge implements JudgePort {
  readonly identity: string
  private readonly baseUrl: string

  constructor(
    baseUrl: string,
    provider: string,
    private readonly model: string,
    private readonly weightsDigest?: string,
  ) {
    this.baseUrl = loopbackBaseUrl(baseUrl)
    this.identity = provider + '/' + model
  }

  fingerprint(): string {
    return hashValue({
      version: JUDGE_PROMPT_VERSION, schema, settings, baseUrl: this.baseUrl,
      identity: this.identity, weights: this.weightsDigest ?? null,
    })
  }

  async judge(request: JudgeRequest, signal: AbortSignal): Promise<JudgeReply> {
    signal.throwIfAborted()
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(120_000)])
    let messages
    try { messages = buildJudgeMessages(request) }
    catch { return { status: 'failed', reason: 'invalid-output', cost: noUsage } }
    let result
    try {
      result = await completeLoopback(this.baseUrl, {
        ...settings, model: this.model, messages,
        response_format: { type: 'json_schema', json_schema: { name: 'judge_verdict', strict: true, schema } },
      }, deadline)
    } catch {
      signal.throwIfAborted()
      return { status: 'failed', reason: 'transport', cost: { ...noUsage, modelCalls: 1 } }
    }
    if (result.finishReason === 'length') return { status: 'failed', reason: 'truncated', cost: result.cost }
    if (result.finishReason !== 'stop') return { status: 'failed', reason: 'invalid-output', cost: result.cost }
    try { return { status: 'ok', verdict: parseVerdict(result.content), cost: result.cost } }
    catch { return { status: 'failed', reason: 'invalid-output', cost: result.cost } }
  }
}
