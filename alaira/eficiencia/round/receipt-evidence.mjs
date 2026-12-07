export const id = s => typeof s === 'string' && /^[a-z0-9-]{1,80}$/.test(s)
const count = n => Number.isSafeInteger(n) && n >= 0
const duration = n => Number.isFinite(n) && n >= 0
export const positive = n => count(n) && n > 0
export const date = x => typeof x === 'string' && Number.isFinite(Date.parse(x))
export const fail = message => { throw new Error('efficiency evidence: ' + message) }
export const record = x => x !== null && typeof x === 'object' && !Array.isArray(x)
export const attemptId = (task, arm, attempt) => JSON.stringify([task, arm, attempt])
export const completeAttempt = r => (r.status === 'pass' || r.status === 'fail') &&
  r.cost?.complete === true && r.policyAudit?.state === 'complete'

/** JSONL is an accounting log, not just a list of successful evaluations. */
export function validateReceipts(rows, digest, tasks) {
  const taskSet = tasks === undefined ? undefined : new Set(tasks)
  const complete = new Map(), attempts = [], terminals = []
  for (const row of rows) {
    if (!record(row) || row.planDigest !== digest || !date(row.at)) fail('receipt does not belong to its frozen plan')
    if (row.terminal !== undefined) {
      if (row.task !== undefined || typeof row.terminal !== 'string' || !count(row.completePairs) || !positive(row.of) ||
          row.completePairs > row.of || (taskSet && row.of !== taskSet.size)) fail('invalid window terminal')
      terminals.push(row)
      continue
    }
    if (!id(row.task) || (taskSet && !taskSet.has(row.task)) || !['base', 'candidate'].includes(row.arm) ||
        ![1, 2].includes(row.attempt) || (row.arm === 'candidate' && row.attempt !== 1) ||
        !['pass', 'fail', 'infra', 'error', 'unsupported'].includes(row.status) || !count(row.wallMs)) fail('invalid attempt identity or status')
    if (row.timing !== undefined && (!record(row.timing) ||
        !duration(row.timing.gapWaitMs) || !duration(row.timing.providerMs))) fail('invalid attempt timing')
    if (row.cost != null && (!record(row.cost) || row.cost.unit !== 'tokens' || !count(row.cost.total) ||
        !count(row.cost.modelCalls) || typeof row.cost.complete !== 'boolean')) fail('invalid observed cost')
    if (row.policyAudit?.state === 'complete' && !count(row.policyAudit.violations)) fail('invalid audit count')
    if (row.usage !== undefined && (!record(row.usage) || !count(row.usage.inputTokens) || !count(row.usage.outputTokens))) fail('invalid token breakdown')
    if (completeAttempt(row)) {
      const key = attemptId(row.task, row.arm, row.attempt)
      if (complete.has(key)) fail('duplicate completed attempt: ' + key)
      complete.set(key, row)
    }
    attempts.push(row)
  }
  return { complete, attempts, terminals, last: rows.at(-1) }
}
