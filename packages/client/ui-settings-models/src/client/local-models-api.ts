/** Browser-safe contracts for the authenticated, local Alaira service. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'

export interface LocalModel {
  external?:boolean
  digestSource?: 'published' | 'local'
  parts?: { file:string;size:number;sha256:string }[]
  id: string
  name: string
  size: number
  path?: string
  format?: string
  sha256?: string
  engine?: string
  details?: { format?: string; quantization_level?: string }
  fit?: {
    state: 'probablemente cabe' | 'muy ajustado' | 'no cabe' | 'desconocido'
    reason: string
    assessedAt: string
    label: string
    quantization?: string | null
    contextWindow?: number | null
    kvEstimateBytes?: number | null
    offload?: 'auto' | 'cpu' | 'capas'
    weightsOnGpuBytes?: number | null
    weightsOnRamBytes?: number | null
    kvOnGpuBytes?: number | null
    kvOnRamBytes?: number | null
    qvac?: { source: string; verdict: string; uncertainty: string; assessedAt: string }
  }
}
export interface LocalSnapshot {
  engines: {
    id: string
    name: string
    available: boolean
    pending?: boolean
    connected?: boolean
    baseURL?: string
    checked?: boolean
    installed?: boolean
    ownedProcess?: boolean
    residency?: 'unloaded' | 'loading' | 'ready' | 'sleeping' | 'error'
    preloadError?: string
    loadMs?: number
    version?:string
    deviceName?:string
    device?:string
    installation?: { status: string; error?: string; receivedBytes?: number; totalBytes?: number }
    models: LocalModel[]
    error?: string
    installUrl: string
    capabilities?: Record<string, boolean>
  }[]
  library: LocalModel[]
  hardware: {
    ramTotalBytes: number
    ramAvailableBytes: number
    cpu: string
    gpus: { name: string; vramBytes?: number }[]
    diskAvailableBytes?: number
  }
  settings: { modelsRoot: string; proposedModelsRoot?: string; autoLoadOnChatOpen?: boolean; maxResidentModels?: number }
  selected: { engine: string; model: string } | null
  downloads: {
    id: string
    useInSessionId?: string
    activationError?: string
    parts?: { file:string;size:number;sha256:string }[]
    sha256?: string
    file?: string
    status: string
    receivedBytes: number
    totalBytes?: number
    error?: string
    notice?: string
  }[]
}
export interface LocalPublisher {
  id: string
  label: string
  author: string
  query: string
  avatar: string | null
  model?: { id: string; author: string; downloads: number; likes: number; url: string } | null
}
export interface LocalPublishers {
  source: string
  online?: boolean
  cached?: boolean
  cachedAt?: string
  publishers: LocalPublisher[]
}
export interface LocalCatalog {
  source: string
  online: boolean
  cached?: boolean
  cachedAt?: string
  offlineError?: string
  models: {
    id: string
    author?: string
    downloads?: number
    likes?: number
    tags?: string[]
    url: string
  }[]
}
export interface LocalFiles {
  cached?: boolean
  cachedAt?: string
  online?: boolean
  repo: string
  revision: string
  license?: string
  publisher?: string
  baseModels?: string[]
  originalAuthors?: string[]
  host?: string
  evaluations?: {
    model: string | null
    task: string | null
    dataset: string | null
    datasetRevision: string | null
    metric: string
    value: number
    sourceURL: string
    revision: string
    date: string | null
    verification: string
  }[]
  files: {
    parts?: { file:string;size:number;sha256:string }[]
    unavailableReason?:string
    file: string
    size?: number
    sha256?: string
    format: string
    quantization?: string
    fit?: {
      status: string
      estimatedMemoryBytes?: number
      reason?: string
      confidence?: string
    }
  }[]
}
export interface LocalAssessment {
  model: string
  advisory: boolean
  assessment: { verdict: string; evidence?: string; floorBytes?: number; reasons: string[]; assumptions: string[] }
}
/** Host-planned settings are advisory until the native process confirms application. */
export interface LocalConfiguration {
  sessionId:string
  provider:string
  engine?:'qvac'|'ollama'
  state?:string
  submitted?: { load: { contextWindow?: number }; device: string } | null
  requested: {
    modelId: string
    fingerprint: string
    contextWindow: number
    maxTokens: number
    cacheType: string | null
    device: string
    requested?: {
      load: { contextWindow?: number; cacheType?: string }
      generation: { maxTokens?: number; temperature?: number; topP?: number; thinking?: boolean }
    }
  }
  applied: { contextWindow: number; maxTokens?: number; cacheType: string | null; device: string } | null
  reloadRequired: boolean
}
/** Local observations; null values mean unavailable, never zero. */
export interface LocalMetricsSnapshot {
  sessionId: string
  provider: string
  model: string
  loadMs: number | null
  preparation: { milliseconds: number; preparedAt: string } | null
  request: {
    status: string
    nativeTiming?: {
      tokens: number
      milliseconds: number
      tokensPerSecond: number | null
      promptMilliseconds: number | null
    }
    finishReason?: string
    requestedMaxTokens?: number
    firstOutputMs: number | null
    elapsedMs: number
    outputTokens: number | null
    effectiveTokensPerSecond: number | null
  } | null
  memory: {
    sampledAt: string
    ramUsedBytes: number
    ramTotalBytes: number
    harnessRssBytes: number
    gpu: { name: string; usedBytes: number; totalBytes: number } | null
  }
}
/** Portable execution profiles; private session bindings never appear in exported entries. */
export interface LocalProfilesSnapshot {
  provider: string | null
  model: string | null
  captureSupported: boolean
  sessionId: string | null
  version: 1
  activeProfile: string | null
  profiles: {
    version: 1
    id: string
    createdAt: string
    contextWindow?: number
    engine: { id: string; version: string; device: string }
    definition: {
      model: string
      variants: { sha256: string; defaults: { load: { contextWindow?: number } } }[]
    }
    tools: { names: string[] }
  }[]
}
declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface ResourceProtocolMap {
    'alaira-models': LocalSnapshot
    'alaira-catalog': LocalCatalog
    'alaira-publishers': LocalPublishers
    'alaira-files': LocalFiles
    'alaira-fit': LocalAssessment
    'alaira-configuration': LocalConfiguration
    'alaira-metrics': LocalMetricsSnapshot
    'alaira-profiles': LocalProfilesSnapshot
  }
}
const BASE = '/api/alaira/local-models'
export async function localRequest<T>(
  path: string,
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    credentials: 'same-origin',
    ...(signal ? { signal } : {}),
    ...(body
      ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
      : {}),
  })
  const payload: unknown = await response.json()
  if (!response.ok)
    throw new Error(
      typeof payload === 'object' && payload && 'error' in payload
        ? String(payload.error)
        : `HTTP ${response.status}`,
    )
  return payload as T
}
/** Ask the active model resource to refresh without changing its identity. */
export function refreshLocalModels(): void {
  window.dispatchEvent(new Event('alaira-models-refresh'))
}

/** Transport belongs to registration, never to React components. */
export function registerLocalModelResources(ctx: Context): void {
  for (const protocol of [
    'alaira-models',
    'alaira-catalog',
    'alaira-publishers',
    'alaira-files',
    'alaira-fit',
    'alaira-configuration',
    'alaira-metrics',
    'alaira-profiles',
  ] as const) {
    ctx.effect(
      () =>
        ctx.resources.register({
          protocol,
          async *open(
            address,
            { signal },
          ): AsyncIterable<
            RemoteResult<
              LocalSnapshot
              | LocalCatalog
              | LocalPublishers
              | LocalFiles
              | LocalAssessment
              | LocalConfiguration
              | LocalMetricsSnapshot
              | LocalProfilesSnapshot
            >
          > {
            const url = new URL(address)
            const path =
              protocol === 'alaira-models'
                ? ''
                : protocol === 'alaira-catalog'
                  ? `/catalog?q=${encodeURIComponent(url.searchParams.get('q') ?? '')}`
                  : protocol === 'alaira-publishers'
                    ? '/catalog/publishers'
                    : protocol === 'alaira-files'
                      ? `/catalog/files?repo=${encodeURIComponent(url.searchParams.get('repo') ?? '')}`
                      : protocol === 'alaira-configuration'
                        ? `/chat/configuration?sessionId=${encodeURIComponent(url.searchParams.get('sessionId') ?? '')}`
                        : protocol === 'alaira-metrics'
                          ? `/chat/metrics?sessionId=${encodeURIComponent(url.searchParams.get('sessionId') ?? '')}`
                          : protocol === 'alaira-profiles'
                            ? `/profiles?sessionId=${encodeURIComponent(url.searchParams.get('sessionId') ?? '')}`
                            : `/fit?model=${encodeURIComponent(url.searchParams.get('model') ?? '')}`
            do {
              try {
                const value = await localRequest<
                  LocalSnapshot
                  | LocalCatalog
                  | LocalPublishers
                  | LocalFiles
                  | LocalAssessment
                  | LocalConfiguration
                  | LocalMetricsSnapshot
                  | LocalProfilesSnapshot
                >(path, undefined, signal)
                if (signal.aborted) return
                yield { ok: true, value }
              } catch (error) {
                if (signal.aborted) return
                yield {
                  ok: false,
                  error: Object.assign(
                    new Error(
                      error instanceof Error ? error.message : String(error),
                    ),
                    {
                      code: 'gateway/bad-request' as const,
                      details: {},
                      isDSHRemoteError: true as const,
                    },
                  ),
                }
              }
              if (protocol !== 'alaira-models' && protocol !== 'alaira-metrics') return
              await new Promise<void>((resolve) => {
                const done = (): void => {
                  clearTimeout(timer)
                  signal.removeEventListener('abort', done)
                  window.removeEventListener('alaira-models-refresh', done)
                  resolve()
                }
                const timer = setTimeout(done, 3000)
                signal.addEventListener('abort', done, { once: true })
                if (protocol === 'alaira-models') window.addEventListener('alaira-models-refresh', done, { once: true })
              })
            } while (!signal.aborted)
          },
        }),
      `alaira: ${protocol} resource`,
    )
  }
}
