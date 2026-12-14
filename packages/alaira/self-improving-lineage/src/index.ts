/** Local lineage panel JSON API gated on `alairaSelfImproving.config.enabled`. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-client-connection'
import {
  CampaignAlreadyRunningError,
  CampaignModeDeniedError,
  SelfImprovingDisabledError,
  type CampaignControlStatus,
  type CampaignStartReceipt,
  type SelfImprovingLineageJsonl,
  type SelfImprovingLineagePanel,
} from '@deepseek-ai/dsh-alaira-self-improving'

export const name = 'alaira-self-improving-lineage'
export const inject = ['webServer', 'connection', 'alairaSelfImproving'] as const

const BASE = '/api/alaira/self-improving/lineage'
const CAMPAIGN_BASE = '/api/alaira/self-improving/campaign'
const EXPORT_NAME = 'alaira-lineage.jsonl'

export interface LineagePanelHttpResult {
  readonly status: number
  readonly body: unknown
}

export interface LineageExportHttpResult {
  readonly status: number
  readonly contentType: string
  readonly body: string
  readonly sha256?: string
  readonly records?: number
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(value))
}

function sendExport(res: ServerResponse, result: LineageExportHttpResult): void {
  res.statusCode = result.status
  res.setHeader('content-type', result.contentType)
  res.setHeader('cache-control', 'no-store')
  if (result.status === 200) {
    res.setHeader('content-disposition', `attachment; filename="${EXPORT_NAME}"`)
    if (result.sha256 !== undefined) res.setHeader('x-alaira-lineage-sha256', result.sha256)
    if (result.records !== undefined) res.setHeader('x-alaira-lineage-records', String(result.records))
  }
  res.end(result.body)
}

/** Pure handler for focused tests (no live HTTP). */
export async function resolveSelfImprovingLineagePanelHttp(
  ctx: Pick<Context, 'alairaSelfImproving'>,
): Promise<LineagePanelHttpResult> {
  try {
    const panel = await ctx.alairaSelfImproving.readLineagePanel()
    return { status: 200, body: panel }
  }
  catch (error) {
    if (error instanceof SelfImprovingDisabledError) {
      return { status: 404, body: { enabled: false, error: 'self-improving-disabled' } }
    }
    throw error
  }
}

/** Pure handler for the sanitized JSONL export (no live HTTP). */
export async function resolveSelfImprovingLineageExportHttp(
  ctx: Pick<Context, 'alairaSelfImproving'>,
): Promise<LineageExportHttpResult> {
  try {
    const exported: SelfImprovingLineageJsonl = await ctx.alairaSelfImproving.exportLineageJsonl()
    return {
      status: 200,
      contentType: 'application/jsonl; charset=utf-8',
      body: exported.jsonl,
      sha256: exported.sha256,
      records: exported.records,
    }
  }
  catch (error) {
    if (error instanceof SelfImprovingDisabledError) {
      return {
        status: 404,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({ enabled: false, error: 'self-improving-disabled' }),
      }
    }
    throw error
  }
}

async function readSessionId(req: IncomingMessage): Promise<string | undefined> {
  let body = ''
  for await (const chunk of req) {
    body += String(chunk)
    if (body.length > 1024) throw new Error('Invalid request')
  }
  const value: unknown = body ? JSON.parse(body) : {}
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => key !== 'sessionId')) throw new Error('Invalid request')
  if (!('sessionId' in value)) return undefined
  if (typeof value.sessionId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(value.sessionId)) throw new Error('Invalid request')
  return value.sessionId
}

/** Serve lineage reads and campaign controls on the authenticated host listener. */
export function apply(ctx: Context): void {
  const connection = ctx.connection
  function register(
    path: string,
    method: 'GET' | 'POST',
    handle: (req: IncomingMessage, res: ServerResponse, owner: boolean) => Promise<void>,
  ) {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path,
      handler: async (req, res) => {
        const admission = connection.admit(req)
        if ('rejection' in admission) {
          sendJson(res, admission.rejection, { error: 'Local authentication required' })
          return
        }
        if (req.method !== method) {
          res.setHeader('allow', method)
          sendJson(res, 405, { error: 'Method not allowed' })
          return
        }
        try {
          await handle(req, res, admission.peer.principal.kind === 'owner')
        }
        catch (error) {
          sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) })
        }
      },
    }))
  }

  register('/api/alaira/self-improving/baseline/start', 'POST', async (req, res, owner) => {
    try {
      if (!owner) {
        sendJson(res, 403, { error: 'Local owner required' })
        return
      }
      sendJson(res, 200, await ctx.alairaSelfImproving.startBaselineFromUi(await readSessionId(req)))
    }
    catch (error) {
      if (error instanceof SelfImprovingDisabledError) sendJson(res, 404, { enabled: false, error: 'self-improving-disabled' })
      else if (error instanceof CampaignModeDeniedError || error instanceof CampaignAlreadyRunningError) {
        sendJson(res, 409, { error: error.code })
      }
      else sendJson(res, 400, { error: 'baseline-evaluation-failed' })
    }
  })
  register(`${BASE}/panel`, 'GET', async (_, res) => {
    const result = await resolveSelfImprovingLineagePanelHttp(ctx)
    sendJson(res, result.status, result.body)
  })
  register(`${BASE}/export`, 'GET', async (_, res) => {
    sendExport(res, await resolveSelfImprovingLineageExportHttp(ctx))
  })
  register(`${CAMPAIGN_BASE}/status`, 'GET', async (_, res) => {
    const result = await resolveSelfImprovingCampaignStatusHttp(ctx)
    sendJson(res, result.status, result.body)
  })
  register(`${CAMPAIGN_BASE}/start`, 'POST', async (req, res) => {
    const sessionId = req.headers['content-type']?.includes('application/json') ? await readSessionId(req) : undefined
    const result = await resolveSelfImprovingCampaignStartHttp(ctx, sessionId)
    sendJson(res, result.status, result.body)
  })
}

export async function resolveSelfImprovingCampaignStatusHttp(
  ctx: Pick<Context, 'alairaSelfImproving'>,
): Promise<LineagePanelHttpResult> {
  try {
    const body: CampaignControlStatus = await ctx.alairaSelfImproving.readCampaignStatus()
    return { status: 200, body }
  }
  catch (error) {
    if (error instanceof SelfImprovingDisabledError) {
      return { status: 404, body: { enabled: false, error: 'self-improving-disabled' } }
    }
    throw error
  }
}

export async function resolveSelfImprovingCampaignStartHttp(
  ctx: Pick<Context, 'alairaSelfImproving'>,
  sessionId?: string,
): Promise<LineagePanelHttpResult> {
  try {
    const body: CampaignStartReceipt = await ctx.alairaSelfImproving.startCampaignFromUi(sessionId)
    return { status: 200, body }
  }
  catch (error) {
    if (error instanceof SelfImprovingDisabledError) {
      return { status: 404, body: { enabled: false, error: 'self-improving-disabled' } }
    }
    if (error instanceof CampaignModeDeniedError || error instanceof CampaignAlreadyRunningError) {
      return { status: 409, body: { error: error.code } }
    }
    throw error
  }
}

export type { SelfImprovingLineagePanel }
