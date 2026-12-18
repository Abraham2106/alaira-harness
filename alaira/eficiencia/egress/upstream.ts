/**
 * The provider the egress proxy forwards to. One place decides it, so the round, the manifest and the plan agree.
 * Selected by ALAIRA_PROVIDER (default: vercel). The key is read from the environment or the ignored .env.local,
 * never printed or written; the plan records only the provider's host.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export interface Upstream { readonly id: 'vercel' | 'openrouter', readonly url: string, readonly host: string, readonly keyEnv: string }

const PROVIDERS: Readonly<Record<Upstream['id'], Omit<Upstream, 'id' | 'host'>>> = {
  vercel: { url: 'https://ai-gateway.vercel.sh/v1', keyEnv: 'AI_GATEWAY_API_KEY' },
  openrouter: { url: 'https://openrouter.ai/api/v1', keyEnv: 'OPENROUTER_API_KEY' },
}

export const CREDENTIAL_MARKERS = ['.env.local', 'OPENROUTER_API_KEY', 'AI_GATEWAY_API_KEY'] as const
// Allow for shorter variants than the usual token lengths and catch tokens embedded in other text.
export const CREDENTIAL_PATTERNS = [/vck_[A-Za-z0-9_-]{16,}/, /sk-or-v1-[A-Za-z0-9]{16,}/] as const

export function selectUpstream(env: Readonly<Record<string, string | undefined>> = process.env): Upstream {
  const id = (env.ALAIRA_PROVIDER ?? 'vercel') as Upstream['id']
  const provider = PROVIDERS[id]
  if (!provider) throw new Error(`ALAIRA_PROVIDER must be one of ${Object.keys(PROVIDERS).join(', ')}`)
  return { id, ...provider, host: new URL(provider.url).host }
}

export function loadUpstreamKey(root: string, upstream: Upstream): string {
  if (!process.env[upstream.keyEnv] && existsSync(join(root, '.env.local'))) process.loadEnvFile(join(root, '.env.local'))
  const key = process.env[upstream.keyEnv]?.trim() ?? ''
  if (!key) throw new Error(`the ${upstream.id} credential (${upstream.keyEnv}) is unavailable`)
  return key
}

/** Require explicit zero prices, including any additional billable dimensions. */
export function assertFreeModels(catalog: unknown, models: readonly string[]): void {
  const rows = (catalog as { data?: { id?: unknown, pricing?: Record<string, unknown> }[] } | null)?.data
  if (!Array.isArray(rows) || !models.length) throw new Error('Free campaign requires a model catalog')
  const zero = (value: unknown) => value === 0 || (typeof value === 'string' && /^0(?:\.0+)?$/.test(value))
  for (const model of new Set(models)) {
    const matches = rows.filter(row => row?.id === model)
    const prices = matches.length === 1 ? matches[0]?.pricing : undefined
    if (!prices || !zero(prices.input) || !zero(prices.output) || !Object.values(prices).every(zero)) {
      throw new Error('Missing, ambiguous or nonzero Vercel pricing for ' + model)
    }
  }
}

/**
 * The context window DSH declares for the acting model must fit the window the catalog advertises for it, when it
 * advertises one; otherwise DSH would let history grow past what the provider accepts before compacting.
 */
export function assertContextWindow(catalog: unknown, model: string, declared: number): void {
  const rows = (catalog as { data?: { id?: unknown, context_window?: unknown }[] } | null)?.data
  const window = Array.isArray(rows) ? rows.find(row => row?.id === model)?.context_window : undefined
  if (typeof window === 'number' && Number.isSafeInteger(window) && window > 0 && declared > window) {
    throw new Error(`${model} accepts ${window} context tokens, but the DSH route declares ${declared}: set model.contextWindow`)
  }
}

/** @param acting The acting model and the context window its DSH route declares, checked against the same catalog. */
export async function checkFreeCampaign(upstream: Upstream, models: readonly string[],
  acting?: { readonly model: string, readonly contextWindow: number }): Promise<void> {
  if (upstream.id !== 'vercel') throw new Error('Free campaign requires Vercel AI Gateway')
  const response = await fetch(PROVIDERS.vercel.url + '/models', {
    redirect: 'error', signal: AbortSignal.timeout(15_000), cache: 'no-store',
  })
  if (!response.ok) throw new Error('Cannot verify Vercel pricing: HTTP ' + response.status)
  const catalog: unknown = await response.json()
  assertFreeModels(catalog, models)
  if (acting !== undefined) assertContextWindow(catalog, acting.model, acting.contextWindow)
}
