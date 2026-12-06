import { appendFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { isAbsolute } from 'node:path'

export const name = 'alaira-efficiency-observer'
const limit = 2048
function readPathForm(args) {
  if (args === null) return 'missing'
  try {
    const path = JSON.parse(args)?.file_path
    if (typeof path !== 'string' || !path) return 'missing'
    if (/^(?:[A-Za-z]:|[/\\~])/.test(path)) return 'absolute'
    return path.split(/[/\\]/).includes('..') ? 'parent' : 'relative'
  } catch { return 'missing' }
}
const tools = new Set(['read','glob','grep'])
const providerCodes = new Set(['AUTH','QUOTA_EXCEEDED','RATE_LIMIT','INVALID_REQUEST','SERVER','TIMEOUT','TRANSPORT','PI_AI_ERROR','EMPTY_RESPONSE','CONTEXT_WINDOW_EXCEEDED','ABORTED'])
const codes = new Set(['UNKNOWN_TOOL','INVALID_ARGUMENTS','INVALID_PARAMS','PERMISSION_DENIED','POLICY_DENIED','TIMEOUT','ABORTED'])

/** Content-free, in-memory fold of one DSH turn; never an audit or evaluation authority. */
export function observeTurn() {
  const pending = new Map(), seen = new Set(), toolCounts = Object.create(null)
  let calls = 0, results = 0, repeats = 0, errors = 0, outputBytes = 0, capped = false
  let retryEvents = 0, compactions = 0, unmatchedResults = 0
  const failedReadPathForms = {absolute:0,parent:0,relative:0,missing:0}
  const providerFailures = {}
  const observe = (event, now) => {
    const d = event.data
    switch (event.type) {
      case 'tool/call': {
        if (calls >= limit) { capped = true; break }
        calls++
        const name = tools.has(d.name) ? d.name : 'other'
        const group = toolCounts[name] ??= { calls:0, errors:0, timedResults:0, wallMs:0, outputBytes:0, errorKinds:{} }
        group.calls++
        // Fingerprints are ephemeral. Never write them or argument values to disk.
        const args = typeof d.arguments === 'string' && d.arguments.length <= 32768 ? d.arguments : null
        if (args !== null) {
          const key = createHash('sha256').update(d.name).update('\0').update(args).digest('hex')
          if (seen.has(key)) repeats++
          seen.add(key)
        }
        pending.set(d.callId, { group, now, form: name === 'read' ? readPathForm(args) : undefined })
        break
      }
      case 'tool/result': {
        const call = pending.get(d.message?.toolCallId)
        if (!call) { unmatchedResults++; break }
        pending.delete(d.message.toolCallId)
        results++
        if (d.message.isError === true) {
          errors++
          if (call.form) failedReadPathForms[call.form]++
          call.group.errors++
          const code = codes.has(d.error?.code) ? d.error.code : 'other'
          call.group.errorKinds[code] = (call.group.errorKinds[code] ?? 0) + 1
        }
        if (Number.isFinite(now) && Number.isFinite(call.now) && now >= call.now) {
          call.group.wallMs += Math.round(now - call.now)
          call.group.timedResults++
        }
        for (const block of d.message.content ?? []) {
          if (block.type === 'text' && typeof block.text === 'string') {
            const bytes = Buffer.byteLength(block.text)
            call.group.outputBytes += bytes
            outputBytes += bytes
          }
        }
        break
      }
      case 'assistant/attempt': {
        const terminal = Array.isArray(d?.stream) ? d.stream.findLast(part =>
          part?.type === 'chunk' && part.chunk?.type === 'finish')?.chunk?.reason : undefined
        if (terminal?.kind === 'error' || terminal?.kind === 'aborted') {
          const raw = terminal.failure?.code
          const code = providerCodes.has(raw) ? raw : 'other'
          providerFailures[code] = (providerFailures[code] ?? 0) + 1
        }
        break
      }
      case 'llm/retry-started': retryEvents++; break
      case 'compaction/summary':
      case 'compaction/prune': compactions++; break
      default: break
    }
  }
  return {
    observe,
    summary: () => structuredClone({ calls, results, repeats, errors, outputBytes,
      unmatchedResults, incomplete: capped || calls !== results || unmatchedResults > 0,
      retryEvents, compactions, failedReadPathForms, providerFailures, toolCounts }),
  }
}

export function apply(ctx, config) {
  if (!isAbsolute(config?.outputFile ?? '')) throw new Error('Expected absolute owner-controlled observation file')
  const sessions = new WeakMap()
  ctx.on('session/event', (session, event) => {
    let turn = sessions.get(session)
    if (!turn) { turn = observeTurn(); sessions.set(session, turn) }
    turn.observe(event, performance.now())
    if (event.type === 'turn/end') {
      sessions.delete(session)
      // Observability is optional: failure cannot convert a task or audit outcome.
      try { appendFileSync(config.outputFile, JSON.stringify(turn.summary()) + '\n', { mode:0o600 }) } catch { /* absence is reported by the caller */ }
    }
  })
}
