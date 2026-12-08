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
}

export interface EgressReport {
  readonly forwarded: number
  readonly blocked: number
  readonly timing: Readonly<EgressTiming>
  readonly violations: readonly Violation[]
  readonly rateLimit: RateLimitKind | null
  readonly budgetBlocked?: boolean
  readonly retryAfterSeconds?: number
  /** Raw bodies, kept in memory only in audit mode (loopback), for preflight capture. */
  readonly captured: readonly string[]
}

interface EgressTiming {
  gapWaitMs: number
  providerMs: number
  requests: number
}

const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d+\/v1$/

export class EgressAuditModeError extends Error {}

export class EgressProxy {
  readonly #options: Required<Omit<EgressOptions, 'rules'>> & { rules: readonly EgressRule[] }
  #server: Server | undefined
  #busy = false
  #lastFinished = -Infinity
  #scope: EgressScope | null = null
  #report: { forwarded: number, blocked: number, timing: EgressTiming, violations: Violation[], rateLimit: RateLimitKind | null, budgetBlocked?: boolean, retryAfterSeconds?: number, captured: string[] } | null = null

  constructor(options: EgressOptions) {
    const mode = options.mode ?? 'enforce'
    if (mode === 'audit' && !LOOPBACK.test(options.upstream)) throw new EgressAuditModeError('audit mode requires a loopback upstream')
    this.#options = { ...options, mode, minGapMs: options.minGapMs ?? 0, rules: options.rules ?? EGRESS_RULES }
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
    this.#report = { forwarded: 0, blocked: 0, timing: { gapWaitMs: 0, providerMs: 0, requests: 0 }, violations: [], rateLimit: null, captured: [] }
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
    const row = { task: scope?.task ?? null, arm: scope?.arm ?? null, bytes: Buffer.byteLength(raw), bodySha256: digest(raw) }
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
      await this.#forward(raw, row, res, settle, readyAt)
    } finally { this.#lastFinished = performance.now(); this.#busy = false }
  }

  async #forward(raw: string, row: Record<string, unknown>, res: import('node:http').ServerResponse, settle: ((total?: number, status?: number) => void) | null, readyAt: number): Promise<void> {
    const report = this.#report
    const sentAt = performance.now()
    const gapWaitMs = sentAt - readyAt
    if (report) { report.timing.requests++; report.timing.gapWaitMs += gapWaitMs }
    let upstream: Response
    try {
      upstream = await fetch(this.#options.upstream + '/chat/completions', { method: 'POST', body: raw, redirect: 'error',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.#options.key } })
    } catch {
      this.#log({ ...row, decision: 'forwarded', upstream: 'unreachable', gapWaitMs, ttfbMs: null, streamMs: null })
      res.writeHead(502, { 'Content-Type': 'application/json' }); res.end('{}'); return
    }
    const firstByteAt = performance.now()
    const ttfbMs = firstByteAt - sentAt
    if (report) report.forwarded++
    let rateLimit: RateLimitKind | undefined
    let streamMs: number | null = null
    try {
      if (upstream.status === 429) {
        const body = await upstream.text()
        rateLimit = classifyRateLimit(body, Object.fromEntries(upstream.headers.entries()))
        const retry = retryAfterSeconds(upstream.headers.get('retry-after'))
        if (report) {
          report.rateLimit = rateLimit
          if (retry !== undefined) report.retryAfterSeconds = retry
        }
        settle?.(undefined, 429)
        res.writeHead(429, { 'Content-Type': 'application/json' })
        if (body) res.write(body)
      } else {
        res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') ?? 'text/event-stream' })
        const usage = settle && upstream.ok && upstream.headers.get('content-type')?.startsWith('text/event-stream')
          ? generationUsage() : null
        if (upstream.body) for await (const chunk of upstream.body) { usage?.push(chunk); res.write(chunk) }
        if (settle) settle(usage?.finish(), upstream.status)
      }
      const endAt = performance.now()
      streamMs = endAt - firstByteAt
    } finally {
      if (report) report.timing.providerMs += ttfbMs + (streamMs ?? 0)
      this.#log({ ...row, decision: 'forwarded', status: upstream.status, rateLimit, gapWaitMs, ttfbMs, streamMs })
    }
    res.end()
  }
}
