/** Local lineage panel JSON API gated on `alairaSelfImproving.config.enabled`. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'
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

type ConnectionPeer = HostConnectionHandle

function authenticate(
  connection: ConnectionPeer,
  req: IncomingMessage,
  res: ServerResponse,
): boolean {
  const admission = connection.admit(req)
  if (!('rejection' in admission)) return true
  const rejection = admission.rejection
  sendJson(res, rejection, { error: 'Local authentication required' })
  return false
}

/** Register the lineage panel GET and sanitized export GET on the authenticated host listener. */
export function apply(ctx: Context): void {
  const connection = ctx.connection
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/api/alaira/self-improving/baseline/start',
    handler: async (req, res) => {
      if (!authenticate(connection, req, res)) return
      if (req.method !== 'POST') {
        res.setHeader('allow', 'POST')
        sendJson(res, 405, { error: 'Method not allowed' })
        return
      }
      try {
        const admission = connection.admit(req)
        if ('rejection' in admission || admission.peer.principal.kind !== 'owner') {
          sendJson(res, 403, { error: 'Local owner required' })
          return
        }
        let body = ''
        for await (const chunk of req) {
          body += String(chunk)
          if (body.length > 1024) throw new Error('Invalid request')
        }
        const value: unknown = body ? JSON.parse(body) : {}
        if (!value || typeof value !== 'object' || Array.isArray(value)
          || Object.keys(value).some(key => key !== 'sessionId')
          || 'sessionId' in value && (typeof value.sessionId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(value.sessionId))) throw new Error('Invalid request')
        sendJson(res, 200, await ctx.alairaSelfImproving.startBaselineFromUi('sessionId' in value ? value.sessionId as string : undefined))
      }
      catch (error) {
        if (error instanceof SelfImprovingDisabledError) sendJson(res, 404, { enabled: false, error: 'self-improving-disabled' })
        else if (error instanceof CampaignModeDeniedError || error instanceof CampaignAlreadyRunningError) {
          sendJson(res, 409, { error: error.code })
        }
        else sendJson(res, 400, { error: 'baseline-evaluation-failed' })
      }
    },
  }))
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${BASE}/panel`,
    handler: async (req, res) => {
      if (!authenticate(connection, req, res)) return
      if (req.method !== 'GET') {
        res.setHeader('allow', 'GET')
        sendJson(res, 405, { error: 'Method not allowed' })
        return
      }
      try {
        const result = await resolveSelfImprovingLineagePanelHttp(ctx)
        sendJson(res, result.status, result.body)
      }
      catch (error) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
    },
  }))
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${BASE}/export`,
    handler: async (req, res) => {
      if (!authenticate(connection, req, res)) return
      if (req.method !== 'GET') {
        res.setHeader('allow', 'GET')
        sendJson(res, 405, { error: 'Method not allowed' })
        return
      }
      try {
        sendExport(res, await resolveSelfImprovingLineageExportHttp(ctx))
      }
      catch (error) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
    },
  }))
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${CAMPAIGN_BASE}/status`,
    handler: async (req, res) => {
      if (!authenticate(connection, req, res)) return
      if (req.method !== 'GET') {
        res.setHeader('allow', 'GET')
        sendJson(res, 405, { error: 'Method not allowed' })
        return
      }
      try {
        const result = await resolveSelfImprovingCampaignStatusHttp(ctx)
        sendJson(res, result.status, result.body)
      }
      catch (error) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
    },
  }))
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${CAMPAIGN_BASE}/start`,
    handler: async (req, res) => {
      if (!authenticate(connection, req, res)) return
      if (req.method !== 'POST') {
        res.setHeader('allow', 'POST')
        sendJson(res, 405, { error: 'Method not allowed' })
        return
      }
      try {
        let sessionId: string | undefined
        if (req.headers['content-type']?.includes('application/json')) {
          let body = ''
          for await (const chunk of req) { body += String(chunk); if (body.length > 1024) throw new Error('Invalid request') }
          const value: unknown = body ? JSON.parse(body) : {}
          if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => key !== 'sessionId')
            || 'sessionId' in value && (typeof value.sessionId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(value.sessionId))) throw new Error('Invalid request')
          if ('sessionId' in value) sessionId = value.sessionId as string
        }
        const result = await resolveSelfImprovingCampaignStartHttp(ctx, sessionId)
        sendJson(res, result.status, result.body)
      }
      catch (error) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
    },
  }))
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
    if (error instanceof CampaignModeDeniedError) {
      return { status: 409, body: { error: error.code } }
    }
    if (error instanceof CampaignAlreadyRunningError) {
      return { status: 409, body: { error: error.code } }
    }
    throw error
  }
}

export type { SelfImprovingLineagePanel }
