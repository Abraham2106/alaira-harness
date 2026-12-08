/** Content-free signal for a one-surface prompt proposal. It cannot authorize evaluation. */
const TRIGGER = Object.freeze({ grepOutputBytes: 8192, readCalls: 20 })
export const ENUMERATION_HINT = 'When a task explicitly requires exhaustive coverage of records, enumerate the required paths first and read each once. Do not add a broad grep pass that duplicates files you must read anyway. For selective lookups, use a narrow targeted search. Check that the evidence covers every requested result.'

export function nominateFromDevelopment(summary) {
  const [plan,...rows] = summary
  if (plan?.experiment !== 'development-only-scout' || plan.surface !== 'lean' ||
      !/^[a-f0-9]{64}$/.test(plan.inputBoundaryDigest ?? '') ||
      rows.at(-1)?.terminal !== 'complete') return null
  const ids = new Set(plan.tasks.map(t=>t.id)), complete = new Set()
  let matches = 0
  for (const row of rows.slice(0,-1)) {
    if (!ids.has(row.task) || !['base','target'].includes(row.arm)) return null
    const key = row.arm + ':' + row.task
    if (complete.has(key)) return null
    complete.add(key)
    const o = row.toolObservation, grepBytes = o?.toolCounts?.grep?.outputBytes, reads = o?.toolCounts?.read?.calls
    if (row.status === 'pass' && row.cost?.complete === true && row.policyAudit?.state === 'complete' &&
        row.policyAudit.violations === 0 && o?.incomplete === false && Number.isSafeInteger(grepBytes) &&
        Number.isSafeInteger(reads) && grepBytes >= TRIGGER.grepOutputBytes && reads >= TRIGGER.readCalls) matches++
  }
  if (!ids.size || complete.size !== 2 * ids.size || matches === 0) return null
  return Object.freeze({ surface:'prompt', component:'enumerate-before-reading', trigger:TRIGGER,
    observedTrajectories:matches, expectedEffect:'fewer redundant discovery calls and less resent context',
    risk:'narrow search may be faster when the task does not require full coverage',
    promptSuffix:ENUMERATION_HINT, evidence:'development-only; hypothesis, not a gain' })
}
