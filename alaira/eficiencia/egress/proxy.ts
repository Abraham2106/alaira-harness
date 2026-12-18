/**
 * Egress gateway between the evaluated harness and the provider. The harness is configured with this loopback URL and
 * a dummy key; the real key exists only here and is attached only to requests the policy allows for the scope in
 * flight. Authorization is scoped: `within(scope, work)` opens it for one evaluation and always closes it, and reports
 * what happened during that evaluation (forwarded, blocked, rate-limited). The log is content-free.
 */
import { createServer, type Server } from 'node:http'
import { appendFileSync } from 'node:fs'
import { digest, MalformedRequestError, normalizeOutboundSession, parseOutboundRequest } from './request.ts'
import { evaluatePolicy, type BlockMatch, type EgressRule, type EgressScope, EGRESS_RULES, type Violation } from './policy.ts'
import { writeBlockDiagnostics } from './block-diagnostics.ts'
import { generationUsage } from './generation-usage.mjs'
import { classifyRateLimit, retryAfterSeconds, type RateLimitKind } from './rate-limit.ts'

export type EgressMode = 'enforce' | 'audit'

export interface EgressOptions {
  /** OpenAI-compatible base URL, e.g. https://openrouter.ai/api/v1, or a loopback stand-in. */
  readonly upstream: string
  readonly key: string
  /** Absolute path of the content-free JSONL log. */
  readonly log: string
  /** 'audit' forwards despite violations and only records them; refused unless the upstream is loopback. */
  readonly mode?: EgressMode
  readonly minGapMs?: number
  readonly rules?: readonly EgressRule[]
  readonly rateLimitRetry?: RateLimitRetryOptions
}

/**
 * Retries of one transient 429 inside the gateway, before any byte reaches the harness. The harness sees a single
 * request and a single response, so no model turn is replayed; every upstream attempt is still counted and logged.
 */
export interface RateLimitRetryOptions {
  /** Defaults to 2. */
  readonly maxRetries?: number
  /** A Retry-After beyond this is honoured by not retrying here. Defaults to 60 s. */
  readonly maxWaitMs?: number
  /** Wait without a Retry-After header: fallbackMs × 2^retry, capped at maxWaitMs. Defaults to 5 s. */
  readonly fallbackMs?: number
  readonly sleep?: (ms: number) => Promise<void>
}

export interface EgressReport {
  readonly forwarded: number
  readonly blocked: number
  readonly timing: Readonly<EgressTiming>
  readonly violations: readonly Violation[]
  readonly rateLimit: RateLimitKind | null
  readonly budgetBlocked?: boolean
  readonly retryAfterSeconds?: number
  /** Upstream 429s the gateway retried itself; `forwarded` counts them too. */
  readonly rateLimitRetries: number
  /** Raw bodies, kept in memory only in audit mode (loopback), for preflight capture. */
  readonly captured: readonly string[]
}

interface EgressTiming {
  gapWaitMs: number
  providerMs: number
  requests: number
}

const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d+\/v1$/

/** Serialized size of the newest message and of every message before it, to attribute growth of resent history. */
function messageBytes(raw: string): { lastMessageBytes: number, priorMessagesBytes: number } | undefined {
  try {
    const messages = JSON.parse(raw)?.messages
    if (!Array.isArray(messages) || messages.length === 0) return undefined
    const sizes = messages.map(message => Buffer.byteLength(JSON.stringify(message) ?? ''))
    return { lastMessageBytes: sizes.at(-1)!, priorMessagesBytes: sizes.slice(0, -1).reduce((sum, size) => sum + size, 0) }
  } catch { return undefined }
}

export class EgressAuditModeError extends Error {}

export class EgressProxy {
  readonly #options: Required<Omit<EgressOptions, 'rules' | 'rateLimitRetry'>> & { rules: readonly EgressRule[] }
  #server: Server | undefined
  #busy = false
  #lastFinished = -Infinity
  #scope: EgressScope | null = null
  #report: { forwarded: number, blocked: number, timing: EgressTiming, violations: Violation[], rateLimit: RateLimitKind | null, budgetBlocked?: boolean, retryAfterSeconds?: number, rateLimitRetries: number, captured: string[] } | null = null
  readonly #retry: Required<RateLimitRetryOptions>

  constructor(options: EgressOptions) {
    const mode = options.mode ?? 'enforce'
    if (mode === 'audit' && !LOOPBACK.test(options.upstream)) throw new EgressAuditModeError('audit mode requires a loopback upstream')
    const { rateLimitRetry, ...rest } = options
    this.#options = { ...rest, mode, minGapMs: options.minGapMs ?? 0, rules: options.rules ?? EGRESS_RULES }
    const retry = { maxRetries: 2, maxWaitMs: 60_000, fallbackMs: 5_000, ...rateLimitRetry }
    for (const value of [retry.maxRetries, retry.maxWaitMs, retry.fallbackMs]) {
      if (!Number.isSafeInteger(value) || value < 0) throw new Error('egress: invalid rate-limit retry option')
    }
    this.#retry = { ...retry, sleep: rateLimitRetry?.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms))) }
  }

  get url(): string {
    const address = this.#server?.address()
    if (!address || typeof address === 'string') throw new Error('egress proxy is not listening')
    return `http://127.0.0.1:${address.port}/v1`
  }

  async start(): Promise<this> {
    this.#server = createServer((req, res) => {
      void this.#handle(req, res).catch(() => {
        if (res.headersSent) res.destroy()
        else { res.writeHead(502); res.end('{}') }
      })
    })
    await new Promise<void>(resolve => this.#server!.listen(0, '127.0.0.1', resolve))
    return this
  }

  close(): void { this.#server?.closeAllConnections(); this.#server?.close() }

  /** Authorize `scope` for the duration of `work` only. Concurrent scopes are refused. */
  async within<T>(scope: EgressScope, work: () => Promise<T>): Promise<{ result: PromiseSettledResult<T>, report: EgressReport }> {
    if (this.#scope !== null) throw new Error('egress: one evaluation at a time')
    this.#scope = scope
    this.#report = { forwarded: 0, blocked: 0, timing: { gapWaitMs: 0, providerMs: 0, requests: 0 }, violations: [], rateLimit: null, rateLimitRetries: 0, captured: [] }
    try {
      const result = await work().then(value => ({ status: 'fulfilled', value }) as const, reason => ({ status: 'rejected', reason }) as const)
      return { result, report: structuredClone(this.#report) }
    } finally { this.#scope = null; this.#report = null }
  }

  #log(row: Record<string, unknown>): void { appendFileSync(this.#options.log, JSON.stringify({ at: new Date().toISOString(), ...row }) + '\n') }

  async #handle(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): Promise<void> {
    const scope = this.#scope, report = this.#report
    const chunks: Buffer[] = []
    let bytes = 0
    for await (const chunk of req) {
      bytes += chunk.length
      if (bytes > 4 * 1024 * 1024) { if (report) report.blocked++; res.writeHead(413); res.end(); return }
      chunks.push(chunk as Buffer)
    }
    const readyAt = performance.now()
    let raw = Buffer.concat(chunks).toString('utf8')
    let settle: ((total?: number, status?: number) => void) | null = null
    let violations: readonly Violation[]
    const diagnosticsDir = this.#options.mode === 'enforce' ? process.env.ALAIRA_EGRESS_BLOCK_DIAG : undefined
    const matches: BlockMatch[] = []
    if (scope === null || report === null || scope !== this.#scope || report !== this.#report) violations = [{ rule: 'scope', reason: 'no evaluation is authorized' }]
    else if (req.method !== 'POST' || req.url !== '/v1/chat/completions') violations = [{ rule: 'route', reason: 'unexpected method or path' }]
    else {
      try {
        raw = normalizeOutboundSession(raw, scope.instructions)
        if (scope.projectRequest) raw = scope.projectRequest(raw)
        const request = parseOutboundRequest(raw, scope.instructions)
        violations = evaluatePolicy(request, scope, this.#options.rules, diagnosticsDir ? match => { matches.push(match) } : undefined)
        if (violations.length === 0 && scope.meterGeneration) settle = scope.meterGeneration(request)
        if (violations.length === 0 && ((scope.meterGeneration && !settle) ||
            (scope.reserveGeneration && !scope.reserveGeneration(request)))) {
          report.budgetBlocked = true
          violations = [{ rule: 'generation-budget', reason: 'generation upper bound exceeds remaining budget' }]
        }
      }
      catch (error) { violations = [{ rule: 'parse', reason: error instanceof MalformedRequestError ? error.message : 'unparseable request' }] }
    }
    const row = { task: scope?.task ?? null, arm: scope?.arm ?? null, bytes: Buffer.byteLength(raw), bodySha256: digest(raw), ...messageBytes(raw) }
    if (report) { report.violations.push(...violations); if (this.#options.mode === 'audit') report.captured.push(raw) }
    if (violations.length && (this.#options.mode === 'enforce' || scope === null || scope !== this.#scope || report !== this.#report)) {
      if (report) report.blocked++
      let diagnosticWriteFailed = false
      if (diagnosticsDir && scope && matches.length) {
        try { writeBlockDiagnostics(diagnosticsDir, matches, scope.forbidden, this.#options.key) }
        catch { diagnosticWriteFailed = true }
      }
      this.#log({ ...row, decision: 'blocked', violations, ...(diagnosticWriteFailed ? { diagnosticWriteFailed } : {}) })
      res.writeHead(403, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { code: 403, message: 'egress blocked: request outside the authorized scope' } }))
      return
    }
    if (this.#busy) { if (report) report.blocked++; res.writeHead(409); res.end(); return }
    this.#busy = true
    try {
      const deadline = this.#lastFinished + this.#options.minGapMs
      for (let wait = deadline - performance.now(); wait > 0; wait = deadline - performance.now()) {
        await new Promise(resolve => setTimeout(resolve, Math.ceil(wait)))
      }
      if (scope !== this.#scope || report !== this.#report || res.destroyed) { res.end(); return }
      await this.#forward(raw, row, res, settle, readyAt, () => scope === this.#scope && report === this.#report && !res.destroyed)
    } finally { this.#lastFinished = performance.now(); this.#busy = false }
  }

  async #forward(raw: string, row: Record<string, unknown>, res: import('node:http').ServerResponse, settle: ((total?: number, status?: number) => void) | null, readyAt: number, current: () => boolean): Promise<void> {
    const report = this.#report
    for (let attempt = 1; ; attempt++) {
      const sentAt = performance.now()
      const gapWaitMs = sentAt - readyAt
      if (report) { report.timing.requests++; report.timing.gapWaitMs += gapWaitMs }
      let upstream: Response
      try {
        upstream = await fetch(this.#options.upstream + '/chat/completions', { method: 'POST', body: raw, redirect: 'error',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.#options.key } })
      } catch {
        this.#log({ ...row, attempt, decision: 'forwarded', upstream: 'unreachable', gapWaitMs, ttfbMs: null, streamMs: null })
        res.writeHead(502, { 'Content-Type': 'application/json' }); res.end('{}'); return
      }
      const firstByteAt = performance.now()
      const ttfbMs = firstByteAt - sentAt
      if (report) report.forwarded++
      let rateLimit: RateLimitKind | undefined
      let streamMs: number | null = null
      let waitMs: number | undefined
      let tokens: { inputTokens: number, outputTokens: number } | undefined
      try {
        if (upstream.status === 429) {
          const body = await upstream.text()
          rateLimit = classifyRateLimit(body, Object.fromEntries(upstream.headers.entries()))
          const retry = retryAfterSeconds(upstream.headers.get('retry-after'))
          waitMs = this.#retryWait(rateLimit, retry, attempt - 1)
          if (waitMs === undefined) {
            if (report) {
              report.rateLimit = rateLimit
              if (retry !== undefined) report.retryAfterSeconds = retry
            }
            settle?.(undefined, 429)
            res.writeHead(429, { 'Content-Type': 'application/json' })
            if (body) res.write(body)
          } else if (report) report.rateLimitRetries++
        } else {
          res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') ?? 'text/event-stream' })
          const usage = upstream.ok && upstream.headers.get('content-type')?.startsWith('text/event-stream')
            ? generationUsage() : null
          if (upstream.body) for await (const chunk of upstream.body) { usage?.push(chunk); res.write(chunk) }
          const total = usage?.finish()
          tokens = usage?.tokens()
          if (settle) settle(total, upstream.status)
        }
        const endAt = performance.now()
        streamMs = endAt - firstByteAt
      } finally {
        if (report) report.timing.providerMs += ttfbMs + (streamMs ?? 0)
        this.#log({ ...row, attempt, decision: 'forwarded', status: upstream.status, rateLimit, gapWaitMs, ttfbMs, streamMs,
          ...(waitMs === undefined ? {} : { retryInMs: waitMs }), ...tokens })
      }
      if (waitMs === undefined) break
      // Nothing was written to the harness yet: wait, then resend the same request if its evaluation is still open.
      await this.#retry.sleep(Math.max(waitMs, this.#options.minGapMs))
      if (!current()) { res.end(); return }
      readyAt = performance.now()
    }
    res.end()
  }

  /** Milliseconds to wait before retrying a 429 here, or undefined to pass it to the harness. */
  #retryWait(kind: RateLimitKind, retryAfter: number | undefined, retries: number): number | undefined {
    const { maxRetries, maxWaitMs, fallbackMs } = this.#retry
    if (kind === 'daily' || retries >= maxRetries) return undefined
    const wait = retryAfter !== undefined ? retryAfter * 1000 : Math.min(fallbackMs * 2 ** retries, maxWaitMs)
    return wait <= maxWaitMs ? wait : undefined
  }
}
