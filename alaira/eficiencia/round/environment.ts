/**
 * Evaluation environment: builds the audited DSH evaluator used by every arm, preflight and real run alike, so the
 * only differences between arms are the canonical profile patches. Everything that is not the candidate is pinned
 * here and enters the plan digest: neutral empty home, UTC, time context off, workspace-relative presentation,
 * no shell, bridge v2, content-free observer, dummy key (the real key lives only in the egress proxy).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DshSdkTaskEvaluator } from '../../../alaira-core/src/hosts/dsh-sdk/index.ts'
import { profilePatchText, profilePersonaSuffix, type HarnessComponents } from '../../../alaira-core/src/hosts/dsh-sdk/profile-patch.ts'
import { digest } from '../egress/request.ts'
import { auditedDshOptions } from './dsh-launch.ts'
import type { Arm } from './plan.ts'

export interface EnvironmentOptions {
  readonly root: string
  /** Round directory: every generated overlay, home and work tree lives under it. */
  readonly dir: string
  readonly model: string
  /** Context window the DSH route declares; see {@link loopbackRoutePatch}. */
  readonly contextWindow?: number
  readonly maxOutput?: number
  readonly taskDeadlineMs?: number
  readonly baseDirectory?: string
  readonly minimalPersona?: boolean
  readonly baseComponents: HarnessComponents
  readonly change: HarnessComponents
}

export interface EvaluationResult {
  readonly status: 'pass' | 'fail' | 'error' | 'unsupported'
  readonly usage?: { readonly inputTokens: number, readonly outputTokens: number }
  readonly cost: { readonly unit: 'tokens', readonly total: number, readonly modelCalls: number, readonly complete: boolean }
  readonly policyAudit?: { readonly state: string, readonly violations: number }
}

/** One evaluator bound to an endpoint; `evaluate` runs one task in one arm. */
export interface BoundEvaluator {
  evaluate(task: any, arm: Arm, onArtifact?: (artifact: {text?: string})=>void): Promise<EvaluationResult>
  /** Content-free observation of the last finished turn (tool calls, tool errors, provider failure codes). */
  lastObservation(): unknown
}

export const DUMMY_KEY = 'egress-local'

/** Context window declared when none is configured. It was the only value before 2026-12-18, so routes that omit it
 * keep their exact text and evaluator identity. */
export const DEFAULT_CONTEXT_WINDOW = 1_048_576

/**
 * The only DSH provider route an evaluation may use: the loopback egress proxy, with a dummy key in
 * OPENROUTER_API_KEY. The real key lives only in the proxy, so DSH has no way to reach a provider directly.
 * `contextWindow` is what DSH believes the model accepts; it decides when DSH compacts history.
 */
export function loopbackRoutePatch(baseURL: string, model: string, contextWindow: number = DEFAULT_CONTEXT_WINDOW): string {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(baseURL)) throw new Error('DSH task transport requires a loopback proxy')
  if (!Number.isSafeInteger(contextWindow) || contextWindow < 1) throw new Error('DSH route context window must be a positive integer')
  return ['- id: llm-pi-ai', '  config:', '    providers:', '      openrouter:', '        api: openai-completions',
    '        baseURL: ' + JSON.stringify(baseURL), '        apiKeyEnv: OPENROUTER_API_KEY', '        retryPolicy:', '          mode: normal',
    '          maxRetries: 0', '        models:', '          - id: ' + JSON.stringify(model), '            contextWindow: ' + contextWindow,
    '- id: session-telemetry-otel', '  disabled: true', '- id: otel', '  disabled: true', ''].join('\n')
}

export class EvaluationEnvironment {
  readonly #o: EnvironmentOptions
  readonly #home: string
  readonly #overlay: string
  readonly patches: Readonly<Record<Arm, string>>

  constructor(options: EnvironmentOptions) {
    this.#o = options
    this.#home = join(options.dir, 'neutral-home')
    for (const sub of ['AppData/Roaming', 'AppData/Local']) mkdirSync(join(this.#home, sub), { recursive: true })
    this.#overlay = join(options.dir, 'evaluation-context.yml')
    writeFileSync(this.#overlay, EvaluationEnvironment.overlayText(options.root))
    const persona = options.minimalPersona ? '' : profilePersonaSuffix(options.baseDirectory ?? join(options.root, 'alaira/campanas/dsh-api-v1/base'), [{ path: 'userland/prompts/base.txt' }])
    this.patches = {
      base: profilePatchText(persona, options.baseComponents),
      candidate: profilePatchText(persona, { ...options.baseComponents, ...options.change }),
    }
  }

  static overlayText(root: string): string {
    return ['- id: time-context', '  disabled: true', '- insert:', '    - id: alaira-workspace-presentation',
      '      name: ' + JSON.stringify(join(root, 'alaira/eficiencia/host/workspace-presentation.mjs')), ''].join('\n')
  }

  /** Digests of everything pinned here, for the plan. */
  static pins(root: string): Record<string, string> {
    const file = (path: string) => digest(readFileSync(join(root, path)))
    return {
      bridge: file('alaira-core/hosts-patches/sdk-workspace-evaluation-policy-v2.mjs'),
      noShell: file('alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml'),
      workspacePresentation: file('alaira/eficiencia/host/workspace-presentation.mjs'),
      observer: file('alaira/eficiencia/host/observer.mjs'),
      contextOverlay: digest(EvaluationEnvironment.overlayText('<repo>')),
      evaluator: file('alaira-core/src/hosts/dsh-sdk/evaluator.ts'),
      runtime: file('alaira-core/src/hosts/dsh-sdk/runtime.ts'),
      transport: file('alaira-core/src/hosts/dsh-sdk/jsonrpc.ts'),
      launch: file('alaira/eficiencia/round/dsh-launch.ts'),
      profilePatch: file('alaira-core/src/hosts/dsh-sdk/profile-patch.ts'),
      isolatedAudit: file('alaira-core/src/hosts/dsh-sdk/isolated-audit.ts'),
      egressPolicy: file('alaira/eficiencia/egress/policy.ts') + file('alaira/eficiencia/egress/provenance.ts') + file('alaira/eficiencia/egress/request.ts'),
      egressProxy: file('alaira/eficiencia/egress/proxy.ts'),
      preflight: file('alaira/eficiencia/round/preflight.ts') + file('alaira/eficiencia/round/surface.mjs'),
      environment: 'neutral-home, TZ=UTC, time-context off, dummy key',
    }
  }

  /** An evaluator whose provider endpoint is `baseURL` (always the egress proxy). `name` separates work trees. */
  bind(baseURL: string, name: string): BoundEvaluator {
    const { root, dir } = this.#o
    const route = join(dir, name + '.route.yml')
    writeFileSync(route, loopbackRoutePatch(baseURL, this.#o.model, this.#o.contextWindow))
    const observations = join(dir, name + '.observations.jsonl')
    const observer = join(dir, name + '.observer.yml')
    writeFileSync(observer, '- insert:\n    - id: alaira-efficiency-observer\n      name: ' + JSON.stringify(join(root, 'alaira/eficiencia/host/observer.mjs'))
      + '\n      config:\n        outputFile: ' + JSON.stringify(observations) + '\n')
    const env: Record<string, string> = { DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', OPENROUTER_API_KEY: DUMMY_KEY, TZ: 'UTC',
      USERPROFILE: this.#home, HOME: this.#home,
      APPDATA: join(this.#home, 'AppData', 'Roaming'), LOCALAPPDATA: join(this.#home, 'AppData', 'Local') }
    for (const n of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP']) if (process.env[n]) env[n] = process.env[n]!
    const evaluator = new DshSdkTaskEvaluator(auditedDshOptions({
      root,
      routePatch: route,
      extraPatches: [this.#overlay, observer],
      env,
      workRoot: join(dir, name + '-work'),
      timeouts: { initializeMs: 240_000, requestMs: 300_000 },
      turnTimeoutMs: this.#o.taskDeadlineMs,
      bridge: 'v2',
      revision: 'rsi-auditado-v2',
    }))
    const driver = { metadata: { apiVersion: 1, id: 'openrouter', kind: 'openrouter', tools: 'native', implementation: { name: 'dsh-sdk', version: '1' } } }
    const read = () => existsSync(observations) ? readFileSync(observations, 'utf8').trim().split('\n').filter(Boolean) : []
    let seen = 0
    return {
      evaluate: async (task, arm, onArtifact) => {
        seen = read().length
        const signal = this.#o.taskDeadlineMs === undefined ? new AbortController().signal : AbortSignal.timeout(this.#o.taskDeadlineMs)
        const answer = await evaluator.evaluate(task, driver as never, { provider: 'openrouter', model: this.#o.model, ...(this.#o.maxOutput === undefined ? {} : {maxTokens:this.#o.maxOutput}) },
          { signal, alive: () => !signal.aborted }, { canonicalProfilePatch: this.patches[arm], ...(onArtifact ? {onArtifact} : {}) })
        return { status: answer.verification.status as EvaluationResult['status'], usage: answer.usage, cost: answer.cost as EvaluationResult['cost'],
          policyAudit: answer.policyAudit as EvaluationResult['policyAudit'] }
      },
      lastObservation: () => { const rows = read().slice(seen); return rows.length === 1 ? JSON.parse(rows[0]!) : null },
    }
  }
}
