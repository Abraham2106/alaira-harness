import { once } from 'node:events'
import { appendFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { assertProposerSampling, deriveProposerSeed } from '../../../alaira-core/src/proposer/contracts.ts'
import { CREDENTIAL_PATTERNS } from './upstream.ts'

const ROUTE = '/v1/chat/completions'
const MAX_REQUEST_BYTES = 4 * 1024 * 1024
const MAX_RESPONSE_BYTES = 256 * 1024
const TIMEOUT_MS = 120_000

interface ProposerGatewayOptions {
  readonly upstream: string
  readonly key: string
  readonly model: string
  readonly maxTokens: number
  readonly temperature?: number
  readonly schedule?: { readonly seed: string, readonly maxRounds: number, readonly candidateCount: number }
  readonly forbidden: readonly string[]
  readonly log: string
}

type Policy = ProposerGatewayOptions & { readonly seeds: ReadonlySet<number> | undefined }

function allowedSeeds(options: ProposerGatewayOptions): ReadonlySet<number> | undefined {
  const { schedule, temperature } = options
  assertProposerSampling(schedule?.seed, temperature)
  if (schedule === undefined) return undefined
  const { seed, maxRounds, candidateCount } = schedule
  // Bound CPU and memory before computing the allowlist once per campaign.
  if (!Number.isSafeInteger(maxRounds) || maxRounds < 1 || !Number.isSafeInteger(candidateCount)
    || candidateCount < 1 || maxRounds * candidateCount > 100_000) {
    throw new Error('Seeded proposer gateway requires 1 to 100000 campaign slots')
  }
  const seeds = new Set<number>()
  for (let round = 1; round <= maxRounds; round++) {
    for (let index = 1; index <= candidateCount; index++) seeds.add(deriveProposerSeed(seed, round, index))
  }
  return seeds
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validate(raw: string, options: Policy): string | undefined {
  let body: unknown
  try { body = JSON.parse(raw) } catch { return 'invalid-json' }
  const fields = options.seeds === undefined ? 5 : 6
  if (!isRecord(body) || Object.keys(body).length !== fields || body.model !== options.model
    || (options.seeds !== undefined && (typeof body.seed !== 'number' || !options.seeds.has(body.seed)))
    || body.temperature !== (options.temperature ?? 0) || body.stream !== false || !Array.isArray(body.messages) || body.messages.length !== 1
    || typeof body.max_tokens !== 'number' || !Number.isSafeInteger(body.max_tokens)
    || body.max_tokens < 1 || body.max_tokens > options.maxTokens) return 'invalid-shape'
  const message: unknown = body.messages[0]
  if (!isRecord(message) || Object.keys(message).length !== 2 || message.role !== 'user'
    || typeof message.content !== 'string') return 'invalid-shape'

  // JSON.parse collapses duplicate members. Count names in the original JSON to reject that ambiguity.
  let members = 0
  for (const match of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*(:)?/gs)) {
    if (match[1] === ':') members++
  }
  if (members !== fields + 2) return 'invalid-shape'

  const texts = [raw, options.model, message.content]
  for (const value of options.forbidden) {
    const quoted = JSON.stringify(value).slice(1, -1)
    if (value && texts.some(text => text.includes(value) || text.includes(quoted))) return 'forbidden-content'
  }
  if (CREDENTIAL_PATTERNS.some(pattern => texts.some(text => pattern.test(text)))) return 'forbidden-content'
}

async function readResponse(response: Response): Promise<Buffer> {
  const reader = response.body?.getReader()
  if (reader === undefined) return Buffer.alloc(0)
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return Buffer.concat(chunks, bytes)
      bytes += value.byteLength
      if (bytes > MAX_RESPONSE_BYTES) throw new Error('proposer upstream response exceeds its byte limit')
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

async function handle(req: IncomingMessage, res: ServerResponse, options: Policy): Promise<void> {
  const chunks: Buffer[] = []
  let bytes = 0
  const audit = (decision: 'allowed' | 'blocked', reason: string, status: number) => {
    appendFileSync(options.log, JSON.stringify({ at: new Date().toISOString(), decision, reason, bytes, status }) + '\n')
  }
  const block = (reason: string) => {
    audit('blocked', reason, 403)
    res.writeHead(403, { 'Connection': 'close' }).end()
  }
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    if (bytes > MAX_REQUEST_BYTES) return block('request-too-large')
    chunks.push(chunk)
  }
  if (req.method !== 'POST' || req.url !== ROUTE) return block('invalid-route')
  let raw: string
  try { raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks, bytes)) }
  catch { return block('invalid-utf8') }
  const violation = validate(raw, options)
  if (violation !== undefined) return block(violation)

  const controller = new AbortController()
  res.once('close', () => controller.abort())
  if (res.destroyed) return
  let upstream: Response
  let body: Buffer
  try {
    upstream = await fetch(options.upstream.replace(/\/$/, '') + '/chat/completions', {
      method: 'POST', body: raw, redirect: 'manual',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + options.key },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(TIMEOUT_MS)]),
    })
    body = await readResponse(upstream)
  } catch {
    audit('allowed', 'upstream-failed', 502)
    res.writeHead(502).end()
    return
  }
  audit('allowed', 'forwarded', upstream.status)
  const headers = new Headers(upstream.headers)
  const connectionHeaders = headers.get('connection')?.split(',').map(name => name.trim()).filter(Boolean) ?? []
  // Fetch decodes the body. Node supplies the framing for the local response.
  for (const name of [...connectionHeaders, 'connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate',
    'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'content-encoding', 'content-length']) {
    headers.delete(name)
  }
  res.setHeaders(headers)
  res.writeHead(upstream.status).end(body)
}

export async function startProposerGateway(options: ProposerGatewayOptions) {
  const policy = { ...options, seeds: allowedSeeds(options) }
  appendFileSync(options.log, '', { mode: 0o600 })
  const server = createServer({ requestTimeout: TIMEOUT_MS }, (req, res) => {
    void handle(req, res, policy).catch(() => {
      if (res.headersSent) res.destroy()
      else res.writeHead(502).end()
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('proposer gateway is not listening on TCP')
  return {
    url: 'http://127.0.0.1:' + address.port + '/v1',
    close: () => new Promise<void>(resolve => {
      server.close(() => resolve())
      server.closeAllConnections()
    }),
  }
}
