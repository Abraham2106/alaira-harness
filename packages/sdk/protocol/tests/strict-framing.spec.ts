/** Authored protocol samples, not recordings from a CLI or a native confinement certification. */
import { PassThrough } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { JsonRpcLineTransport, type JsonRpcFrameError } from '../src/index.ts'

function setup(protocol: 'jsonrpc2' | 'codex-jsonl' = 'jsonrpc2', maxFrameBytes = 256) {
  const input = new PassThrough(), output = new PassThrough(), failure = vi.fn<(error: JsonRpcFrameError) => void>(), received = vi.fn()
  const transport = new JsonRpcLineTransport(input, output, { maxFrameBytes, protocol, onFailure: failure })
  transport.onNotification(received); transport.start()
  return { input, output, transport, failure, received }
}

it('accepts exact UTF-8 frame size, split characters, CRLF and multiple frames per chunk', () => {
  const line = JSON.stringify({ jsonrpc: '2.0', method: 'progress', params: { text: '中文' } }) + '\r'
  const f = setup('jsonrpc2', Buffer.byteLength(line))
  const bytes = Buffer.from(line + '\n' + line + '\n')
  for (const byte of bytes) f.input.write(Buffer.from([byte]))
  expect(f.received).toHaveBeenCalledTimes(2)
  expect(f.received).toHaveBeenLastCalledWith('progress', { text: '中文' })
  expect(f.failure).not.toHaveBeenCalled()
  f.transport.close()
})

it.each([
  { line: '{not-json}\n', code: 'INVALID_FRAME' },
  { line: '[]\n', code: 'INVALID_FRAME' },
  { line: '{"jsonrpc":"1.0","method":"x"}\n', code: 'INVALID_FRAME' },
  { line: '{"jsonrpc":"2.0","method":"x","params":[]}\n', code: 'INVALID_FRAME' },
  { line: '{"jsonrpc":"2.0","id":{},"result":1}\n', code: 'INVALID_FRAME' },
  { line: '{"jsonrpc":"2.0","id":1,"result":1,"error":{}}\n', code: 'INVALID_FRAME' },
  { line: '{"jsonrpc":"2.0","id":1,"error":{}}\n', code: 'INVALID_FRAME' },
  { line: '\n', code: 'INVALID_FRAME' },
])('fails closed on $line without including payloads in errors', async ({ line, code }) => {
  const f = setup()
  const pending = expect(f.transport.request('pending', {})).rejects.toMatchObject({ code, frame: 1 })
  f.input.write(line)
  f.input.write('{"jsonrpc":"2.0","method":"must-not-run"}\n')
  await pending
  expect(f.failure).toHaveBeenCalledOnce()
  expect(f.received).not.toHaveBeenCalled()
  expect(f.failure.mock.calls[0]?.[0].message).not.toContain(line.trim() || 'secret')
  await expect(f.transport.request('after-failure', {})).rejects.toMatchObject({ code })
  f.transport.close()
})

it('bounds an unterminated frame before decoding and does not retain the oversized suffix', () => {
  const f = setup('jsonrpc2', 8)
  f.input.write(Buffer.alloc(9, 120))
  expect(f.failure).toHaveBeenCalledWith(expect.objectContaining({ code: 'FRAME_LIMIT', frame: 1 }))
  expect(f.input.listenerCount('data')).toBe(0)
  f.transport.close()
})

it('distinguishes invalid UTF-8 from a truncated EOF and reports the current frame', () => {
  const invalid = setup()
  invalid.input.write(Buffer.from([0xff, 10]))
  expect(invalid.failure).toHaveBeenCalledWith(expect.objectContaining({ code: 'INVALID_UTF8' }))
  invalid.transport.close()
  const truncated = setup()
  truncated.input.write('{"jsonrpc":"2.0","method":"ok"}\n{"partial":')
  truncated.input.emit('end')
  expect(truncated.received).toHaveBeenCalledOnce()
  expect(truncated.failure).toHaveBeenCalledWith(expect.objectContaining({ code: 'TRUNCATED_FRAME', frame: 2 }))
  truncated.transport.close()
})

it('supports the explicit Codex JSONL dialect without weakening standard framing', () => {
  const f = setup('codex-jsonl')
  f.input.write('{"method":"progress","params":{}}\n')
  expect(f.received).toHaveBeenCalledOnce()
  f.transport.notify('initialized')
  expect(JSON.parse(String(f.output.read()))).toEqual({ method: 'initialized' })
  f.input.write('{"jsonrpc":"2.0","method":"progress"}\n')
  expect(f.failure).toHaveBeenCalledOnce()
  f.transport.close()
})

it('contains a throwing failure observer and rejects invalid configuration immediately', () => {
  const input = new PassThrough(), transport = new JsonRpcLineTransport(input, new PassThrough(), {
    maxFrameBytes: 1, protocol: 'jsonrpc2', onFailure() { throw new Error('observer failure') },
  })
  transport.start()
  expect(() => { input.write('bad') }).not.toThrow()
  expect(() => { transport.start() }).toThrow('FRAME_LIMIT')
  expect(() => setup('jsonrpc2', 0)).toThrow('positive safe integer')
  transport.close()
})

it('settles pending work when a strict notification handler fails, without leaking its exception', async () => {
  const f = setup()
  f.transport.onNotification(() => { throw new Error('private handler detail') })
  const pending = expect(f.transport.request('pending', {})).rejects.toMatchObject({ code: 'HANDLER_FAILURE', frame: 1 })
  f.input.write('{"jsonrpc":"2.0","method":"progress"}\n')
  await pending
  expect(f.failure.mock.calls[0]?.[0].message).not.toContain('private')
  f.transport.close()
})
