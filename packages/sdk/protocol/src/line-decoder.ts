/** Optional strict JSONL framing; callers retain process termination and task outcome ownership. */
export interface JsonRpcLineLimits {
  /** Maximum incoming frame bytes, excluding LF but including an optional CR. No implicit ceiling. */
  maxFrameBytes: number
  /** Explicit dialect: Codex app-server omits the JSON-RPC version member. */
  protocol: 'jsonrpc2' | 'codex-jsonl'
  /** Content-free terminal framing failure; the transport closes even if this observer throws. */
  onFailure: (error: JsonRpcFrameError) => void
}

/** Safe protocol failure facts; no frame text, ids or peer-authored error messages. */
export class JsonRpcFrameError extends Error {
  /**
   * @param code Stable framing or local delivery failure; never peer-authored text.
   * @param frame One-based incoming frame position.
   */
  constructor(readonly code: 'FRAME_LIMIT' | 'INVALID_FRAME' | 'TRUNCATED_FRAME' | 'INVALID_UTF8' | 'HANDLER_FAILURE', readonly frame: number) {
    super(`JSON-RPC framing failure: ${code} at frame ${frame}`)
    this.name = 'JsonRpcFrameError'
  }
}

/** Incremental byte decoder with a bounded incomplete frame and fatal UTF-8 validation. */
export class JsonRpcLineDecoder {
  private parts: Buffer[] = []
  private bytes = 0
  private frame = 1
  private failed = false
  constructor(private readonly maximum: number, private readonly protocol: JsonRpcLineLimits['protocol']) {
    if (!Number.isSafeInteger(maximum) || maximum < 1) throw new Error('maxFrameBytes must be a positive safe integer')
    if ((protocol as string) !== 'jsonrpc2' && (protocol as string) !== 'codex-jsonl') throw new Error('Unsupported JSON-RPC framing dialect')
  }

  /** Decode complete frames in order; a prior failure permanently closes this decoder.
   * @param chunk Incoming bytes, potentially split inside a UTF-8 character.
   * @param receive Validated object callback and one-based frame position; only the current bounded frame is retained.
   */
  push(chunk: Buffer, receive: (frame: Record<string, unknown>, position: number) => void): void {
    if (this.failed) throw new JsonRpcFrameError('INVALID_FRAME', this.frame)
    let offset = 0
    while (offset < chunk.length) {
      const newline = chunk.indexOf(10, offset)
      const end = newline < 0 ? chunk.length : newline
      const length = end - offset
      if (this.bytes + length > this.maximum) this.fail('FRAME_LIMIT')
      // Copy only a bounded fragment so a tiny partial frame cannot retain an enormous upstream chunk.
      if (length) this.parts.push(Buffer.from(chunk.subarray(offset, end)))
      this.bytes += length
      if (newline < 0) return
      const bytes = Buffer.concat(this.parts, this.bytes)
      this.parts = []; this.bytes = 0
      let text: string
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
      catch { this.fail('INVALID_UTF8') }
      if (!text.trim()) this.fail('INVALID_FRAME')
      let value: unknown
      try { value = JSON.parse(text) }
      catch { this.fail('INVALID_FRAME') }
      if (!this.valid(value)) this.fail('INVALID_FRAME')
      receive(value, this.frame)
      this.frame++
      offset = newline + 1
    }
  }

  /** EOF never turns an incomplete frame into an accepted message. */
  end(): void { if (this.bytes) this.fail('TRUNCATED_FRAME') }

  /** Release retained fragments when the owning transport closes. */
  close(): void { this.parts = []; this.bytes = 0; this.failed = true }

  private fail(code: JsonRpcFrameError['code']): never {
    this.failed = true; this.parts = []; this.bytes = 0
    throw new JsonRpcFrameError(code, this.frame)
  }
  private valid(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    const row = value as Record<string, unknown>
    if (this.protocol === 'jsonrpc2' ? row.jsonrpc !== '2.0' : row.jsonrpc !== undefined) return false
    const id = Object.hasOwn(row, 'id'), method = Object.hasOwn(row, 'method')
    if (id && !(typeof row.id === 'string' || typeof row.id === 'number' && Number.isSafeInteger(row.id))) return false
    if (method) return typeof row.method === 'string' && row.method.length > 0
      && !Object.hasOwn(row, 'result') && !Object.hasOwn(row, 'error')
      && (row.params === undefined || row.params !== null && typeof row.params === 'object' && !Array.isArray(row.params))
    if (!id || Object.hasOwn(row, 'result') === Object.hasOwn(row, 'error')) return false
    if (Object.hasOwn(row, 'result')) return true
    if (!row.error || typeof row.error !== 'object' || Array.isArray(row.error)) return false
    const error = row.error as Record<string, unknown>
    return Number.isSafeInteger(error.code) && typeof error.message === 'string'
  }
}
