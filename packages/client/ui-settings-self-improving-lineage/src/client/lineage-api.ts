/** Browser-safe lineage panel contract and transport. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-resources/client'

export interface LineageRoundRow {
  readonly roundId: string
  readonly roundNumber: number
  readonly decision: string
  readonly candidateId: string
  readonly diffDigest: string
  readonly reasonCodes: readonly string[]
}

export interface LineageActiveProfile {
  readonly profileDigest: string
  readonly markDigest?: string
}

export interface LineageMarkRow {
  readonly digest: string
  readonly gateVersion: string
  readonly ledgerSequence: number
  readonly at: string
}

export interface SelfImprovingLineagePanelSnapshot {
  readonly rounds: readonly LineageRoundRow[]
  readonly activeProfile: LineageActiveProfile | null
  readonly marks: readonly LineageMarkRow[]
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface ResourceProtocolMap {
    'alaira-self-improving-lineage': SelfImprovingLineagePanelSnapshot
  }
}

export const LINEAGE_PANEL_PATH = '/api/alaira/self-improving/lineage/panel'
export const LINEAGE_EXPORT_PATH = '/api/alaira/self-improving/lineage/export'
export const LINEAGE_EXPORT_FILENAME = 'alaira-lineage.jsonl'
export const CAMPAIGN_STATUS_PATH = '/api/alaira/self-improving/campaign/status'
export const CAMPAIGN_START_PATH = '/api/alaira/self-improving/campaign/start'

export interface CampaignStartReceipt {
  readonly campaignId: string
  readonly roundsCompleted: number
  readonly stopReason: string
}

export async function startSelfImprovingCampaign(signal?: AbortSignal): Promise<CampaignStartReceipt> {
  const response = await fetch(CAMPAIGN_START_PATH, {
    method: 'POST',
    credentials: 'same-origin',
    ...(signal ? { signal } : {}),
  })
  const payload: unknown = await response.json()
  if (!response.ok) {
    const message = typeof payload === 'object' && payload && 'error' in payload
      ? String(payload.error)
      : `HTTP ${response.status}`
    throw new Error(message)
  }
  return payload as CampaignStartReceipt
}

export async function fetchLineagePanel(signal?: AbortSignal): Promise<SelfImprovingLineagePanelSnapshot | null> {
  const response = await fetch(LINEAGE_PANEL_PATH, { credentials: 'same-origin', ...(signal ? { signal } : {}) })
  if (response.status === 404) return null
  if (!response.ok) {
    const payload: unknown = await response.json()
    throw new Error(
      typeof payload === 'object' && payload && 'error' in payload
        ? String(payload.error)
        : `HTTP ${response.status}`,
    )
  }
  return response.json() as Promise<SelfImprovingLineagePanelSnapshot>
}

export function registerSelfImprovingLineageResources(ctx: Context): void {
  ctx.effect(() => ctx.resources.register({
    protocol: 'alaira-self-improving-lineage',
    async *open(_address, { signal }) {
      const value = await fetchLineagePanel(signal)
      if (value === null) return
      yield { ok: true, value }
    },
  }))
}
