// Scripted stand-in for `dsh --profile sdk`: speaks the same newline-delimited JSON-RPC, no model.
// Behaviour comes from FAKE_DSH_SCRIPT (JSON): { text, files, usage, crashOnPrompt, hang, recordTo }.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'

const script = JSON.parse(process.env.FAKE_DSH_SCRIPT ?? '{}')
let cwd = process.cwd()
const send = message => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
const event = (sessionId, type, data) => send({ method: 'session.event', params: { sessionId, event: { type, data } } })
const finish = kind => ({ type: 'chunk', time: 4, chunk: { type: 'finish', reason: { kind } } })

createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (method === 'initialize') {
    if (script.stallInitialize) return
    if (script.oversized) return send({ id, result: { padding: 'x'.repeat(1024) } })
    if (script.flood) for (let i = 0; i < 5000; i++) send({ method: 'fixture/noise', params: { i } })
    cwd = params.cwd
    if (script.recordTo) {
      const argv = process.argv.slice(2)
      const lastPatchSha256 = script.lastPatchSha256 && argv.at(-2) === '--patch'
        ? createHash('sha256').update(readFileSync(argv.at(-1))).digest('hex')
        : undefined
      writeFileSync(script.recordTo, JSON.stringify({ argv, home: process.env.DSH_HOME, initialize: params, lastPatchSha256 }))
    }
    if (params.model === 'missing-model') return send({ id, error: { code: -32602, message: 'unknown model route' } })
    return send({ id, result: { serverInfo: { name: 'deepseek-harness-sdk-runtime', version: 'fake-1' } } })
  }
  if (method === 'shutdown') {
    if (script.shutdown === 'no-ack') return process.exit(0)
    if (script.shutdown === 'stall-after-ack') {
      send({ id, result: {} })
      setInterval(() => {}, 1000)
      return
    }
    send({ id, result: script.shutdown === 'malformed-ack' ? null : {} })
    return process.exit(script.shutdown === 'nonzero' ? 17 : 0)
  }
  if (method === 'session/audit' && Object.hasOwn(script, 'audit')) return send({ id, result: script.audit })
  if (method !== 'session/prompt') return send({ id, error: { code: -32601, message: 'method not found' } })
  const { sessionId } = params
  const prompt = params.contentBlocks?.[0]?.text
  if (script.crashOnPrompt) process.exit(7)
  if (script.stallPrompt) return
  send({ id, result: { messageId: 'message-1' } })
  send({ method: 'session.status', params: { sessionId, status: 'running' } })
  event('another-session', 'assistant/message', { message: { content: [{ type: 'text', text: 'not mine' }] } })
  if (script.preReceipt) event(sessionId, 'assistant/message', { message: { content: [{ type: 'text', text: 'stale' }] }, usage: { inputTokens: 999, outputTokens: 999 } })
  event(sessionId, 'agent/inbox/spliced', { inserted: [{ id: 'message-1' }] })
  if (script.hang || prompt === 'fixture-hang') return
  if (prompt === 'fixture-write') writeFileSync(join(cwd, 'result.txt'), 'container output')
  for (const path of script.deleteFixtures ?? []) rmSync(join(cwd, path))
  for (const [path, text] of Object.entries(script.files ?? {})) {
    const target = join(cwd, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, text)
  }
  if (script.failedAttempt || script.meteredAttempt) event(sessionId, 'assistant/attempt', {
    turn: 1, step: 1,
    stream: script.meteredAttempt ? [
      { type: 'chunk', time: 1, chunk: { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } } },
      { type: 'chunk', time: 2, chunk: { type: 'usage', usage: { inputTokens: 3, outputTokens: 4, cacheReadTokens: 2, cacheWriteTokens: 5, totalTokens: 14 } } },
      { type: 'chunk', time: 3, chunk: { type: 'finish', reason: { kind: 'error', failure: { detail: 'not-for-receipt' } } } },
    ] : [],
  })
  if (script.meteredAttempt) event(sessionId, 'llm/retry', { turn: 1, step: 1, retry: 1, retryId: 'not-for-receipt' })
  if (script.toolStep) event(sessionId, 'assistant/message', {
    message: { content: [{ type: 'text', text: 'tool step' }, { type: 'tool-call', id: 'tool-1', name: 'read', arguments: '{}' }] },
    stream: [finish('tool-calls')], usage: { inputTokens: 8, outputTokens: 3, cacheWriteTokens: 3 },
  })
  // The audited host's policy cancels the turn before the next model request (workspace policy v3).
  if (script.hostBudgetStop) {
    event(sessionId, 'turn/end', { turn: 1, reason: { kind: 'aborted', reason: { kind: 'hook', reason: 'task-token-budget' } } })
    return send({ method: 'session.status', params: { sessionId, status: 'idle' } })
  }
  if (!script.noAnswer) event(sessionId, 'assistant/message', {
    ...(script.interrupted ? { interrupted: true } : {}),
    message: { content: [{ type: 'text', text: prompt === 'fixture-env' ? (process.env.ALAIRA_TEST_HOST_SECRET ?? 'absent') : (script.text ?? '') }] },
    ...(script.generationFinish ? { stream: [finish(script.generationFinish)] } : {}),
    ...(script.usage === false ? {} : { usage: { inputTokens: 11, outputTokens: 5, cacheReadTokens: script.invalidCache ? -1 : 2, ...(script.badTotal ? { totalTokens: 20 } : {}) } }),
  })
  if (script.hangAfterUsage) return
  if (script.laterAttempt) event(sessionId, 'assistant/attempt', {
    turn: 1, step: 2, stream: [
      { type: 'chunk', time: 1, chunk: { type: 'block-start', blockType: 'tool-call', index: 0 } },
      { type: 'tool-call-chunks', time0: 2, index: 0, dt: [], id: 'tool-2', name: 'read', args: ['{}'] },
      { type: 'tool-call-chunks', time0: 3, index: 1, dt: [], id: 'tool-3', name: 'read', args: ['{}'] },
      finish('error'),
    ],
  })
  if (script.retry || script.meteredAttempt) event(sessionId, 'llm/retry-started', {})
  if (!script.missingEnd) event(sessionId, 'turn/end', { turn: 1, reason: { kind: script.finishReason ?? 'completed' } })
  send({ method: 'session.status', params: { sessionId, status: 'idle' } })
})
