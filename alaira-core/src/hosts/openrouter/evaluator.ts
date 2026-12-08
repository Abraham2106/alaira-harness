/**
 * Campaign task evaluator backed by an external model on OpenRouter. The candidate profile's prompt files become the
 * system message, the task instructions and fixtures the user message; the reply is checked by the task's own
 * deterministic verifier in a child process. No retries: a failed call surfaces as a cost-bearing error.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isRecord } from '../../tasks/canonical.ts'
import type { EvaluationAuthorityPort, EvaluationRequestPort, ModelDriverPort, TaskEvaluationResultPort, TaskEvaluatorPort } from '../../tasks/ports.ts'
import type { TaskDefinition, TaskResult } from '../../tasks/types.ts'
import { evaluateTaskInVerifierChild } from '../../tasks/verifier-child-runner.ts'
import { completeOpenRouter, type OpenRouterCompletion, type OpenRouterRequest } from './client.ts'

const FILES_CONTRACT = 'For a file task, return a JSON object with one key "files". Its value maps exactly the paths you ' +
  'would create or change to their full UTF-8 contents. Leave unchanged files out. Return no other text.'

export interface OpenRouterTaskEvaluatorOptions {
  readonly maxTokens: number
  readonly apiKey: () => string | undefined
  /** Test seams; production uses the OpenRouter client and the verifier child. */
  readonly complete?: (request: OpenRouterRequest) => Promise<OpenRouterCompletion>
  readonly verify?: (definition: TaskDefinition, artifact: unknown, signal: AbortSignal) => Promise<TaskResult>
}

/** System message built from the profile patch: every prompt file, sorted by path. */
export function systemPromptFromPatch(patchPath: string): string {
  const patch: unknown = JSON.parse(readFileSync(patchPath, 'utf8'))
  if (!isRecord(patch) || !isRecord(patch.files)) throw new Error('openrouter-evaluator: profile patch has no files')
  return Object.entries(patch.files).sort(([left], [right]) => left.localeCompare(right))
    .map(([path, content]) => {
      if (typeof content !== 'string') throw new Error('openrouter-evaluator: profile file is not text: ' + path)
      return content.trim()
    }).filter(Boolean).join('\n\n')
}

/** Artifact for the verifier: text tasks take the reply as is; file tasks take its `files` object. */
export function artifactFromReply(definition: TaskDefinition, text: string): unknown {
  if (definition.manifest.modality !== 'files') return { text }
  let parsed: unknown
  try {
    parsed = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''))
  } catch (_invalidJson) {
    return { text }
  }
  if (isRecord(parsed) && Object.keys(parsed).length === 1 && isRecord(parsed.files)) return { files: parsed.files }
  return { text }
}

export class OpenRouterTaskEvaluator implements TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, { readonly patches?: readonly string[] }> {
  readonly #options: OpenRouterTaskEvaluatorOptions

  constructor(options: OpenRouterTaskEvaluatorOptions) {
    if (!Number.isSafeInteger(options.maxTokens) || options.maxTokens < 1) throw new Error('openrouter-evaluator: invalid maxTokens')
    this.#options = options
  }

  fingerprint(): string {
    return createHash('sha256').update(JSON.stringify({ evaluator: 'alaira-openrouter-v1', temperature: 0,
      maxTokens: this.#options.maxTokens, filesContract: FILES_CONTRACT })).digest('hex')
  }

  async evaluate(definition: TaskDefinition, _driver: ModelDriverPort, request: EvaluationRequestPort,
    authority: EvaluationAuthorityPort, options: { readonly patches?: readonly string[] } = {}): Promise<TaskEvaluationResultPort> {
    const modality = definition.manifest.modality
    if (modality !== 'text' && modality !== 'files') throw new Error('openrouter-evaluator: unsupported modality ' + modality)
    const patchPath = options.patches?.[0]
    if (patchPath === undefined) throw new Error('openrouter-evaluator: a profile patch is required')
    const apiKey = this.#options.apiKey()
    if (!apiKey) throw new Error('openrouter-evaluator: OPENROUTER_API_KEY is not set')
    if (!authority.alive()) throw new Error('openrouter-evaluator: authority revoked')

    const system = [systemPromptFromPatch(patchPath), modality === 'files' ? FILES_CONTRACT : ''].filter(Boolean).join('\n\n')
    const fixtures = definition.manifest.input.fixtures
    const user = definition.manifest.input.instructions +
      (Object.keys(fixtures).length === 0 ? '' : '\n\nFixture files (JSON):\n' + JSON.stringify(fixtures))
    const completion = await (this.#options.complete ?? completeOpenRouter)({
      model: request.model, maxTokens: request.maxTokens ?? this.#options.maxTokens, apiKey, signal: authority.signal,
      messages: [...(system ? [{ role: 'system' as const, content: system }] : []), { role: 'user', content: user }],
    })
    const artifact = artifactFromReply(definition, completion.text)
    const verification = await (this.#options.verify ?? ((def, value, signal) => evaluateTaskInVerifierChild(def, value, { signal })))(
      definition, artifact, authority.signal)
    return { verification, cost: completion.cost, executionComplete: completion.finishReason === 'stop',
      ...(completion.usage === undefined ? {} : { usage: completion.usage }) }
  }
}
