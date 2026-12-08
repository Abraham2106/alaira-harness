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
