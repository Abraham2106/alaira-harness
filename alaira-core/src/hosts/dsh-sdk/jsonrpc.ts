/**
 * Newline-delimited JSON-RPC 2.0 over a child process's stdio. This is the whole wire contract the core shares
 * with a DeepSeek Harness runtime started as `dsh --profile sdk`; no DeepSeek Harness code is imported.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { performance } from 'node:perf_hooks'

/** One server-to-client notification. */
export interface RpcNotification {
  readonly method: string
  readonly params: unknown
}

/** The runtime answered a request with a JSON-RPC error object. */
export class RpcResponseError extends Error {
  readonly code: number
  constructor(method: string, code: number, message: string) {
    super(`${method}: ${message}`)
    this.name = 'RpcResponseError'
    this.code = code
  }
}

/** The runtime exited, or its stdio closed, before a pending request settled. */
export class RpcTransportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RpcTransportError'
  }
}

export interface RpcProcessOptions {
  readonly command: string
  readonly args: readonly string[]
  readonly cwd?: string
  readonly env: NodeJS.ProcessEnv
  /** Largest accepted line, so a runaway runtime cannot exhaust host memory. */
  readonly maxLineBytes?: number
  /** Monotonic time source; wall time must not determine a request deadline. */
  readonly monotonicNow?: () => number
  /** Answers runtime-to-host requests; without it every such request is refused. */
  readonly onRequest?: (method: string, params: unknown) => Promise<unknown>
}

interface RuntimeShutdown {
  readonly acknowledged: boolean
  readonly forced: boolean
  readonly exitCode: number | null
  readonly signal: NodeJS.Signals | null
}

interface Pending {
  readonly method: string
  readonly deadline: number
  readonly timeout: () => void
  readonly resolve: (value: unknown) => void
  readonly reject: (error: Error) => void
}

const STDERR_TAIL_BYTES = 4096
const MAX_QUEUED_NOTIFICATIONS = 4096
const MAX_QUEUED_BYTES = 16 * 1024 * 1024

/** Owns one runtime subprocess: requests, an ordered notification queue and a bounded shutdown. */
export class RpcProcess {
  private readonly child: ChildProcess
  private readonly pending = new Map<number, Pending>()
  private readonly queue: ({ notification: RpcNotification; bytes: number } | undefined)[] = []
  private queueHead = 0
  private readonly waiters: ((value: RpcNotification | undefined) => void)[] = []
  private readonly onRequest: RpcProcessOptions['onRequest']
  private nextId = 1
  private buffer = ''
  private queuedBytes = 0
  private stderrTail = ''
  private failure: RpcTransportError | undefined
  private readonly exited: Promise<void>
  private closing: Promise<RuntimeShutdown> | undefined
  private readonly monotonicNow: () => number

  constructor(options: RpcProcessOptions) {
    const maxLineBytes = options.maxLineBytes ?? 8 * 1024 * 1024
    this.onRequest = options.onRequest
    this.monotonicNow = options.monotonicNow ?? (() => performance.now())
    this.child = spawn(options.command, [...options.args], {
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      env: options.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child.stdout?.setEncoding('utf8')
    this.child.stdin?.on('error', () => this.fail('runtime stdin failed'))
    this.child.stdout?.on('data', (chunk: string) => {
      if (this.failure) return
      this.buffer += chunk
      let start = 0
      let newline = this.buffer.indexOf('\n', start)
      while (newline >= 0) {
        const rawLine = this.buffer.slice(start, newline)
        if (Buffer.byteLength(rawLine) > maxLineBytes) return this.fail('runtime sent an oversized protocol line')
        const line = rawLine.trim()
        start = newline + 1
        if (line.length > 0) this.receive(line)
        if (this.failure) return
        newline = this.buffer.indexOf('\n', start)
      }
      if (start > 0) this.buffer = this.buffer.slice(start)
      if (Buffer.byteLength(this.buffer) > maxLineBytes) this.fail('runtime sent an oversized protocol line')
    })
    this.child.stderr?.setEncoding('utf8')
    this.child.stderr?.on('data', (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-STDERR_TAIL_BYTES)
    })
    this.exited = new Promise((resolve) => {
      this.child.once('error', (error) => { this.fail(`runtime could not start: ${error.message}`); resolve() })
      this.child.once('exit', (code, signal) => {
        this.fail(`runtime exited (${signal ?? String(code)})${this.stderrTail ? `: ${this.stderrTail.trim()}` : ''}`)
        resolve()
      })
    })
  }

  private receive(line: string): void {
    let message: unknown
    try { message = JSON.parse(line) } catch { return this.fail('runtime sent a line that is not JSON') }
    if (typeof message !== 'object' || message === null) return this.fail('runtime sent a non-object message')
    const record = message as Record<string, unknown>
    if (typeof record.method === 'string') {
      if (record.id === undefined) return this.push({ method: record.method, params: record.params }, Buffer.byteLength(line))
      return void this.answer(record.id, record.method, record.params)
    }
    if (typeof record.id !== 'number') return
    const pending = this.pending.get(record.id)
    if (!pending) return
    if (this.monotonicNow() >= pending.deadline) return pending.timeout()
    this.pending.delete(record.id)
    const error = record.error
    if (typeof error === 'object' && error !== null) {
      const { code, message: text } = error as { code?: unknown, message?: unknown }
      pending.reject(new RpcResponseError(pending.method, typeof code === 'number' ? code : 0, typeof text === 'string' ? text : 'error'))
    } else pending.resolve(record.result)
  }

  private async answer(id: unknown, method: string, params: unknown): Promise<void> {
    let reply: Record<string, unknown>
    try {
      if (!this.onRequest) throw new Error(`Unsupported request: ${method}`)
      reply = { jsonrpc: '2.0', id, result: await this.onRequest(method, params) }
    } catch (error) {
      reply = { jsonrpc: '2.0', id, error: { code: -32601, message: error instanceof Error ? error.message : 'refused' } }
    }
    this.write(reply)
  }

  private push(notification: RpcNotification, bytes: number): void {
    const waiter = this.waiters.shift()
    if (waiter) waiter(notification)
    else {
      if (this.queue.length - this.queueHead >= MAX_QUEUED_NOTIFICATIONS || this.queuedBytes + bytes > MAX_QUEUED_BYTES) {
        return this.fail('runtime sent too many queued notifications')
      }
      this.queue.push({ notification, bytes })
      this.queuedBytes += bytes
    }
  }

  private fail(reason: string): void {
    if (this.failure) return
    this.failure = new RpcTransportError(reason)
    this.buffer = ''
    this.queue.length = 0
    this.queueHead = 0
    this.queuedBytes = 0
    for (const pending of this.pending.values()) pending.reject(this.failure)
    this.pending.clear()
    for (const waiter of this.waiters.splice(0)) waiter(undefined)
  }

  private write(message: Record<string, unknown>): void {
    if (this.failure || !this.child.stdin?.writable) return
    this.child.stdin.write(`${JSON.stringify(message)}\n`)
  }

  /** Send one request and wait for its response, cancellation, transport failure or timeout. */
  request(method: string, params: unknown, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    if (this.failure) return Promise.reject(this.failure)
    if (signal?.aborted) return Promise.reject(new RpcTransportError(`${method} aborted`))
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 0x7fffffff) {
      return Promise.reject(new RpcTransportError(`${method} has an invalid timeout`))
    }
    const deadline = this.monotonicNow() + timeoutMs
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort) }
      const onAbort = () => {
        this.pending.delete(id)
        cleanup()
        reject(new RpcTransportError(`${method} aborted`))
      }
      const timeout = () => {
        this.pending.delete(id)
        cleanup()
        reject(new RpcTransportError(`${method} timed out after ${timeoutMs}ms`))
      }
      const timer = setTimeout(timeout, timeoutMs)
      this.pending.set(id, {
        method, deadline, timeout,
        resolve: (value) => { cleanup(); resolve(value) },
        reject: (error) => { cleanup(); reject(error) },
      })
      signal?.addEventListener('abort', onAbort, { once: true })
      if (signal?.aborted) return onAbort()
      this.write({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) })
    })
  }

  /** Next notification in wire order; rejects when the runtime is gone or the signal aborts. */
  async next(signal: AbortSignal): Promise<RpcNotification> {
    signal.throwIfAborted()
    if (this.failure) throw this.failure
    const queued = this.queue[this.queueHead]
    if (queued) {
      this.queuedBytes -= queued.bytes
      // Release the payload immediately; compact only when reclaimed slots dominate.
      this.queue[this.queueHead++] = undefined
      if (this.queueHead === this.queue.length) {
        this.queue.length = 0
        this.queueHead = 0
      } else if (this.queueHead >= 256 && this.queueHead * 2 >= this.queue.length) {
        this.queue.splice(0, this.queueHead)
        this.queueHead = 0
      }
      return queued.notification
    }
    const notification = await new Promise<RpcNotification | undefined>((resolve) => {
      const onAbort = () => {
        const index = this.waiters.indexOf(settle)
        if (index >= 0) this.waiters.splice(index, 1)
        resolve(undefined)
      }
      const settle = (value: RpcNotification | undefined) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      }
      signal.addEventListener('abort', onAbort, { once: true })
      this.waiters.push(settle)
    })
    signal.throwIfAborted()
    if (notification) return notification
    throw this.failure ?? new RpcTransportError('runtime closed')
  }

  /** Ask for shutdown and always reap the process. Trusted evaluations can also require an orderly exit. */
  async close(graceMs = 2000, requireClean = false): Promise<void> {
    this.closing ??= this.shutdown(graceMs)
    const outcome = await this.closing
    if (requireClean && (!outcome.acknowledged || outcome.forced || outcome.exitCode !== 0 || outcome.signal !== null)) {
      throw new RpcTransportError('runtime did not acknowledge shutdown and exit cleanly')
    }
  }

  private async shutdown(graceMs: number): Promise<RuntimeShutdown> {
    let acknowledged = false, forced = false
    if (this.child.exitCode === null && this.child.signalCode === null) {
      await this.request('shutdown', undefined, graceMs).then(result => {
        // The published shutdown contract returns an empty object, not just any non-error response.
        acknowledged = typeof result === 'object' && result !== null && !Array.isArray(result) && Object.keys(result).length === 0
      }, () => undefined)
      this.child.stdin?.end()
      const wait = (ms: number) => Promise.race([this.exited, new Promise<void>(resolve => setTimeout(resolve, ms).unref())])
      await wait(graceMs)
      if (this.child.exitCode === null && this.child.signalCode === null) {
        forced = true
        this.child.kill()
        await wait(graceMs)
      }
      if (this.child.exitCode === null && this.child.signalCode === null) {
        forced = true
        this.child.kill('SIGKILL')
      }
    }
    await this.exited
    return { acknowledged, forced, exitCode: this.child.exitCode, signal: this.child.signalCode }
  }
}
