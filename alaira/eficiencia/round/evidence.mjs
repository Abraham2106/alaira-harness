import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const sha256 = value => createHash('sha256').update(value).digest('hex')
const hash = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
const id = s => typeof s === 'string' && /^[a-z0-9-]{1,80}$/.test(s)
const count = n => Number.isSafeInteger(n) && n >= 0
const positive = n => count(n) && n > 0
const date = x => typeof x === 'string' && Number.isFinite(Date.parse(x))
const fail = message => { throw new Error('efficiency evidence: ' + message) }
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x)
export const attemptId = (task, arm, attempt) => JSON.stringify([task, arm, attempt])
export const completeAttempt = r => (r.status === 'pass' || r.status === 'fail') &&
  r.cost?.complete === true && r.policyAudit?.state === 'complete'
export const controlDue = (base, budget) => completeAttempt(base) && base.status === 'fail' && (budget === null || base.cost.total < budget / 2)

export function decodePlan(raw, round) {
  if (!record(raw) || raw.version !== 3) fail('unsupported plan version; report only with a version-specific reader')
  const { digest, frozenAt, ...body } = raw
  if (!hash(digest) || sha256(JSON.stringify(body)) !== digest) fail('plan digest does not match the frozen body')
  if (!id(round) || raw.round !== round || !date(frozenAt) || !['heldIn', 'heldOut'].includes(raw.partition) ||
      !Array.isArray(raw.tasks) || !raw.tasks.length || !raw.tasks.every(id) || new Set(raw.tasks).size !== raw.tasks.length ||
      !positive(raw.repetition) || !((raw.taskTokenBudget === null && raw.maxOutput === null) || (positive(raw.taskTokenBudget) && positive(raw.maxOutput))) ||
      typeof raw.model !== 'string' || !raw.model || !record(raw.change) || Object.keys(raw.change).length !== 1 ||
      !record(raw.baseComponents) || !record(raw.pins) || !hash(raw.pins.catalog) || !hash(raw.pins.splits) ||
      (raw.rehearsal !== undefined && raw.rehearsal !== true)) fail('malformed frozen plan')
  return raw
}

export function parseReceiptLines(text) {
  return text.split(/\r?\n/).filter(line => line.trim()).map((line, i) => {
    try { return JSON.parse(line) } catch { return fail('invalid receipt JSON at row ' + (i + 1)) }
  })
}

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

export function loadRound(dir, round) {
  const plan = decodePlan(JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8')), round)
  const receipts = join(dir, 'receipts.jsonl')
  const rows = existsSync(receipts) ? parseReceiptLines(readFileSync(receipts, 'utf8')) : []
  const preflightPath = join(dir, 'preflight.json')
  const preflight = existsSync(preflightPath) ? JSON.parse(readFileSync(preflightPath, 'utf8')) : null
  if (preflight !== null && (!record(preflight) || preflight.planDigest !== plan.digest || !record(preflight.checks) ||
      !Object.keys(preflight.checks).length || !Object.values(preflight.checks).every(x => typeof x === 'boolean') ||
      typeof preflight.passed !== 'boolean' || preflight.passed !== Object.values(preflight.checks).every(Boolean) ||
      !hash(preflight.manifestDigest) || !date(preflight.at) || !positive(preflight.firstRequestBytes?.base) ||
      !positive(preflight.firstRequestBytes?.candidate))) fail('incompatible preflight or digest mismatch')
  return { plan, preflight, ...validateReceipts(rows, plan.digest, plan.tasks) }
}

export function projectAttempts(evidence) {
  const { plan, complete, attempts } = evidence
  const get = (task, arm, n) => complete.get(attemptId(task, arm, n))
  const pairs = [], due = [], missingControl = [], unexpectedControl = [], overBudget = [], unprovenBudget = []
  for (const task of plan.tasks) {
    const base = get(task, 'base', 1), candidate = get(task, 'candidate', 1)
    const retry = get(task, 'base', 2)
    const needs = base !== undefined && controlDue(base, plan.taskTokenBudget)
    if (needs) {
      due.push(task)
      if (!retry) missingControl.push(task)
    } else if (retry) unexpectedControl.push(task)
    if (base && candidate) pairs.push({ task, base, candidate, control: needs && retry ? [base, retry] : [base] })
    // An incomplete previous attempt still consumed budget. Unknown usage cannot prove a strict matched budget.
    for (const arm of ['base', 'candidate']) {
      const rows = attempts.filter(r => r.task === task && r.arm === arm)
      if (plan.taskTokenBudget !== null && rows.reduce((sum, r) => sum + (r.cost?.total ?? 0), 0) > plan.taskTokenBudget) overBudget.push({ task, arm })
      if (rows.some(r => r.budget?.strict !== true || r.cost?.complete !== true)) unprovenBudget.push({ task, arm })
    }
  }
  return { pairs, due, missingControl, unexpectedControl, overBudget, unprovenBudget }
}

export function observedSpend(rows) {
  return rows.reduce((s, r) => ({
    attempts: s.attempts + 1, calls: s.calls + (r.cost?.modelCalls ?? 0), tokens: s.tokens + (r.cost?.total ?? 0),
    partialAttempts: s.partialAttempts + (completeAttempt(r) ? 0 : 1),
    partialCalls: s.partialCalls + (completeAttempt(r) ? 0 : (r.cost?.modelCalls ?? 0)),
    partialTokens: s.partialTokens + (completeAttempt(r) ? 0 : (r.cost?.total ?? 0)),
    strictlyUnknownCostAttempts: s.strictlyUnknownCostAttempts + (r.cost?.complete === true ? 0 : 1),
  }), { attempts: 0, calls: 0, tokens: 0, partialAttempts: 0, partialCalls: 0, partialTokens: 0, strictlyUnknownCostAttempts: 0 })
}

export const effectiveIdentity = p => [p.pins.effectiveBase, p.pins.effectiveCandidate, p.pins.evaluator].every(hash)
export function comparableDesign(p) {
  const { pins, change, baseComponents, model, maxOutput, taskTokenBudget } = p
  const sorted = value => record(value) ? Object.fromEntries(Object.keys(value).sort().map(k => [k, sorted(value[k])])) : value
  return sha256(JSON.stringify(sorted({ pins, change, baseComponents, model, maxOutput, taskTokenBudget })))
}
