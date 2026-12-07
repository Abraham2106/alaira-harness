import { appendFileSync, existsSync, readFileSync } from 'node:fs'

export function withoutOutputCap(raw) {
  const body = JSON.parse(raw)
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid request body')
  const {max_tokens: _legacy, max_completion_tokens: _current, ...rest} = body
  return JSON.stringify(rest)
}

const count = n => Number.isSafeInteger(n) && n >= 0

// Durable dispatch and settlement, not a quota. One ledger per task and arm;
// resume only when the existing ledger and committed receipts agree.
export function openUsageLedger(file, identity) {
  let calls = 0, total = 0, settled = 0
  const pending = new Set()
  const apply = row => {
    if (row.identity !== identity || !count(row.call)) throw new Error('usage ledger identity mismatch')
    if (row.type === 'dispatch' && row.call === calls + 1) {
      calls++; pending.add(row.call)
    } else if (row.type === 'usage' && pending.has(row.call) && count(row.total)) {
      pending.delete(row.call); total += row.total; settled++
    } else throw new Error('invalid usage ledger transition')
  }
  if (existsSync(file)) for (const line of readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean)) apply(JSON.parse(line))
  const append = row => {
    const entry = { identity, ...row }
    appendFileSync(file, JSON.stringify(entry) + '\n', { flush: true })
    apply(entry)
  }
  return {
    snapshot: () => ({ calls, total, settled, unknown: pending.size }),
    dispatch() {
      const call = calls + 1
      append({ type: 'dispatch', call })
      return (usage, status) => {
        // An explicit 429 with no usage was rejected, not a successful generation.
        // A transport error or incomplete success stream stays unknown.
        const actual = count(usage) ? usage : status === 429 ? 0 : null
        if (actual !== null) append({ type: 'usage', call, total: actual })
      }
    },
  }
}
