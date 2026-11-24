/** Sanitized campaign control for local UI: status and start, never sealed or partition payloads. */

export class CampaignModeDeniedError extends Error {
  readonly code = 'campaign-mode-required' as const

  constructor() {
    super('self-improving: campaign start requires executionMode campaign')
    this.name = 'CampaignModeDeniedError'
  }
}

export class CampaignAlreadyRunningError extends Error {
  readonly code = 'campaign-already-running' as const

  constructor() {
    super('self-improving: a campaign is already running')
    this.name = 'CampaignAlreadyRunningError'
  }
}

export type CampaignControlStatus = {
  readonly enabled: true
  readonly executionMode: 'campaign' | 'sealed' | 'baseline'
  readonly campaignId: string
  readonly running: boolean
}

export type CampaignStartReceipt = {
  readonly campaignId: string
  readonly roundsCompleted: number
  readonly stopReason: string
}
