import { appendFileSync, existsSync, readFileSync } from 'node:fs'

const nat = n => Number.isSafeInteger(n) && n >= 0
/** Persist reservations before dispatch. Until a complete usage receipt settles one, its whole bound remains charged. */
export function openGenerationBudget(path, { identity, cap, upperBound, settleBeforeNext = false }) {
  if (typeof identity !== 'string' || !identity || !nat(cap) || cap === 0) throw new Error('invalid generation budget')
  const rows = new Map()
  let charged = 0, next = 1, discrepant = false
  const append = event => appendFileSync(path, JSON.stringify({ identity, cap, ...event }) + '\n', { encoding: 'utf8', mode: 0o600, flush: true })
  const admissible = bound => settleBeforeNext
    ? charged < cap && [...rows.values()].every(r=>r.closed)
    : bound <= cap - charged
  function apply(row) {
    if (row.identity !== identity || row.cap !== cap || !nat(row.id) || row.id === 0) throw new Error('generation budget identity mismatch')
    if (row.type === 'reserve') {
      if (row.id !== next || !nat(row.bound) || row.bound === 0 || !admissible(row.bound) || discrepant) throw new Error('invalid budget reservation')
      rows.set(row.id, { bound: row.bound }); next++; charged += row.bound
    } else if (row.type === 'settle') {
      const r = rows.get(row.id)
      if (!r || r.closed || !nat(row.total)) throw new Error('invalid budget settlement')
      r.closed = true
      if (row.total > r.bound) { discrepant = true; charged += row.total - r.bound }
      else charged -= r.bound - row.total
    } else throw new Error('unknown budget row')
  }
  if (existsSync(path)) for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) if (line.trim()) apply(JSON.parse(line))
  return {
    reserve(request) {
      if (discrepant) return null
      const bound = upperBound(request)
      if (!nat(bound) || bound === 0 || !admissible(bound)) return null
      const id = next, row = { type: 'reserve', id, bound }
      append(row)
      apply({ identity, cap, ...row })
      let attempted = false
      return total => {
        if (attempted) throw new Error('budget settlement already attempted')
        attempted = true
        if (!nat(total)) return // Preserve the whole reservation: not a free request.
        const settlement = { type: 'settle', id, total }
        append(settlement)
        apply({ identity, cap, ...settlement })
      }
    },
    snapshot: () => ({ cap, charged, remaining: Math.max(0, cap - charged), reserved: rows.size,
      unsettled: [...rows.values()].filter(r => !r.closed).length, discrepant: discrepant || (settleBeforeNext && charged > cap && [...rows.values()].every(r=>r.closed)) }),
  }
}
