import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import { DshSdkTaskEvaluator, type DshSdkEvaluateOptions } from '../../../alaira-core/src/hosts/dsh-sdk/index.ts'
import { auditedDshOptions } from '../round/dsh-launch.ts'
import { DUMMY_KEY, EvaluationEnvironment, loopbackRoutePatch } from '../round/environment.ts'
import { GuardedTaskEvaluator } from './guarded-evaluator.ts'
import type { EgressProxy } from './proxy.ts'
import { CREDENTIAL_MARKERS, CREDENTIAL_PATTERNS } from './upstream.ts'

export function campaignForbiddenStrings(root: string, providerKey?: string): string[] {
  const localPaths = [homedir(), root].flatMap(path => [path, path.replace(/\\/g, '/')])
  const strings = [...CREDENTIAL_MARKERS, userInfo().username, ...localPaths].filter(value => value.length > 3)
  if (providerKey) strings.push(providerKey)
  return [...new Set(strings)]
}

interface GuardedDshCampaignOptions {
  readonly root: string
  readonly gatewayDir: string
  readonly evaluatorRoot: string
  readonly captureProxy: EgressProxy
  readonly liveProxy: EgressProxy
  readonly model: string
  /** Context window the DSH route declares (launcher model.contextWindow); omission keeps the historical default. */
  readonly contextWindow?: number
  readonly maxTokens: number | null
  readonly upstreamHost: string
  readonly minimalPersona?: boolean
  readonly forbiddenStrings: readonly string[]
  readonly bridge: 'v1' | 'v2'
  readonly replayJournal?: string
  readonly requireClosureEvidence?: boolean
  /**
   * Per-task input-token budget for the live evaluator (see DshSdkEvaluatorOptions.taskTokenBudget). The host enforces
   * it through workspace policy v3, so a stopped task keeps its policy audit. The capture run has no budget.
   */
  readonly taskTokenBudget?: number
}

export function createGuardedDshCampaignEvaluator(options: GuardedDshCampaignOptions) {
  const { root, gatewayDir, evaluatorRoot, captureProxy, liveProxy, model, maxTokens, upstreamHost,
    forbiddenStrings, bridge, replayJournal, requireClosureEvidence, taskTokenBudget, contextWindow } = options
  const home = join(gatewayDir, 'neutral-home')
  for (const sub of ['AppData/Roaming', 'AppData/Local']) mkdirSync(join(home, sub), { recursive: true })
  const overlay = join(gatewayDir, 'evaluation-context.yml')
  writeFileSync(overlay, EvaluationEnvironment.overlayText(root))
  const env: Record<string, string> = {
    DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', OPENROUTER_API_KEY: DUMMY_KEY, TZ: 'UTC',
    USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
  }
  for (const name of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP']) {
    const value = process.env[name]
    if (value) env[name] = value
  }
  const bind = (name: 'capture' | 'live', baseURL: string) => {
    const route = join(gatewayDir, name + '.route.yml')
    writeFileSync(route, loopbackRoutePatch(baseURL, model, contextWindow))
    return new DshSdkTaskEvaluator({ ...auditedDshOptions({
      root, routePatch: route, extraPatches: [overlay], env,
      workRoot: join(evaluatorRoot, name === 'live' ? 'work' : 'capture-work'),
      timeouts: { initializeMs: 240_000, requestMs: 300_000 }, turnTimeoutMs: 1_800_000,
      ...(name === 'live' && replayJournal !== undefined ? { replayJournal } : {}),
      bridge, revision: bridge === 'v1' ? 'rsi-auditado-v1' : 'rsi-auditado-v2',
      ...(name === 'live' && taskTokenBudget !== undefined ? { taskTokenBudget } : {}),
    }) })
  }
  const closures = join(gatewayDir, 'closures.jsonl')
  const evaluator = new GuardedTaskEvaluator<DshSdkEvaluateOptions>({
    capture: bind('capture', captureProxy.url), live: bind('live', liveProxy.url), captureProxy, liveProxy,
    model, maxTokens, upstreamHost, minimalPersona: options.minimalPersona === true, forbidden: { strings: forbiddenStrings, patterns: [...CREDENTIAL_PATTERNS, /Time sampled/, /\btime zone\b/i] },
    onClosure: row => appendFileSync(closures, JSON.stringify(row) + '\n'),
    ...(requireClosureEvidence === undefined ? {} : { requireClosureEvidence }),
  })
  return Object.assign(evaluator, { acceptsCanonicalProfilePatch: true as const })
}
