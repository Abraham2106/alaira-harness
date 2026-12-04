// Scripted stand-in for `dsh --profile sdk` used by the launcher tests: same newline-delimited JSON-RPC, no model.
// It answers a status task correctly only when the alaira-profile-v0 file passed as a patch contains "answer-ok",
// so a campaign can only improve by changing the profile. Records every launch to SCRIPTED_RUNTIME_LOG when set.
import { appendFileSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const argv = process.argv.slice(2)
const patches = argv.flatMap((value, index) => argv[index - 1] === '--patch' ? [value] : [])
const fixed = patches.some(path => {
  try {
    const profile = JSON.parse(readFileSync(path, 'utf8'))
    return profile.format === 'alaira-profile-v0' && Object.values(profile.files).some(text => String(text).includes('answer-ok'))
  } catch {
    const patch = readFileSync(path, 'utf8')
    return patch.includes('- id: system-prompt') && patch.includes('answer-ok')
  }
})
if (process.env.SCRIPTED_RUNTIME_LOG) appendFileSync(process.env.SCRIPTED_RUNTIME_LOG, `${JSON.stringify({ patches: patches.length, fixed })}\n`)
const send = message => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
const event = (sessionId, type, data) => send({ method: 'session.event', params: { sessionId, event: { type, data } } })

createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (method === 'initialize') return send({ id, result: { serverInfo: { name: 'deepseek-harness-sdk-runtime', version: 'scripted-1' } } })
  if (method === 'shutdown') { send({ id, result: {} }); return process.exit(0) }
  if (method !== 'session/prompt') return send({ id, error: { code: -32601, message: 'method not found' } })
  const { sessionId } = params
  send({ id, result: { messageId: 'message-1' } })
  event(sessionId, 'agent/inbox/spliced', { inserted: [{ id: 'message-1' }] })
  event(sessionId, 'assistant/message', {
    message: { content: [{ type: 'text', text: fixed ? '{"status":"ok"}' : '{"status":"pending"}' }] },
    usage: { inputTokens: 20, outputTokens: 6 },
  })
  event(sessionId, 'turn/end', { turn: 1, reason: { kind: 'completed' } })
  send({ method: 'session.status', params: { sessionId, status: 'idle' } })
})
