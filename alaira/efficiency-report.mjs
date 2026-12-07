import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadRound, projectAttempts, observedSpend, effectiveIdentity, comparableDesign } from './eficiencia/round/evidence.mjs'

const root = () => process.env.ALAIRA_ROOT ?? process.cwd()
const pct = (a, b) => a != null && b > 0 ? +((1 - a / b) * 100).toFixed(1) : null
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.round(p * (s.length - 1))] : null }
const summarize = arms => {
  const rs = arms.flat(), verified = arms.filter(rs => rs.some(r => r.status === 'pass')).length
  const sum = f => rs.reduce((a, r) => a + f(r), 0)
  const tokens = { input: rs.every(r => r.usage) ? sum(r => r.usage.inputTokens) : null,
    output: rs.every(r => r.usage) ? sum(r => r.usage.outputTokens) : null, total: sum(r => r.cost.total) }
  const times = arms.map(rows => rows.reduce((t, r) => t + r.wallMs, 0))
  let timing = null
  if (rs.length && rs.every(r => r.timing)) {
    const totals = field => arms.map(rows => rows.reduce((t, r) => t + r.timing[field], 0))
    const gaps = totals('gapWaitMs'), providers = totals('providerMs')
    const local = times.map((wall, i) => wall - gaps[i] - providers[i])
    timing = { p50: { gapWaitMs: q(gaps, .5), providerMs: q(providers, .5), localMs: q(local, .5) } }
  }
  return { verified, of: arms.length, tokens, perVerified: verified ? Object.fromEntries(Object.entries(tokens).map(([k,v]) =>
    [k, v === null ? null : Math.round(v / verified)])) : null, calls: sum(r => r.cost.modelCalls), violations: sum(r => r.policyAudit.violations),
    toolCalls: sum(r => r.toolObservation?.calls ?? 0), failedToolCalls: sum(r => r.toolObservation?.errors ?? 0),
    wallMs: { p50: q(times,.5), p95: q(times,.95) }, timing }
}
const readRound = (id, at) => {
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id)) throw new Error('invalid round id')
  return loadRound(join(at, '.runtime/efficiency', id), id)
}

function summarizeRound(e) {
  const { plan, preflight, attempts, terminals } = e
  const x = projectAttempts(e)
  const base = summarize(x.pairs.map(p => [p.base])), candidate = summarize(x.pairs.map(p => [p.candidate]))
  const control = summarize(x.pairs.filter(p => !x.missingControl.includes(p.task)).map(p => p.control))
  const lost = x.pairs.filter(p => p.candidate.status !== 'pass' && p.control.some(r => r.status === 'pass')).map(p=>p.task)
  const gained = x.pairs.filter(p => p.candidate.status === 'pass' && p.base.status !== 'pass').map(p=>p.task)
  const relative = other => ({ tokens: pct(candidate.perVerified?.total, other.perVerified?.total),
    p50: pct(candidate.wallMs.p50, other.wallMs.p50), p95: pct(candidate.wallMs.p95, other.wallMs.p95) })
  const againstBase = relative(base)
  const againstControl = x.missingControl.length || x.unexpectedControl.length ? { tokens: null, p50: null, p95: null } : relative(control)
  const last = terminals.at(-1), full = x.pairs.length === plan.tasks.length
  const checks = {
    allPairs: full, allControls: x.missingControl.length === 0 && x.unexpectedControl.length === 0,
    terminalComplete: last?.terminal === 'complete' && last.completePairs === plan.tasks.length && last === e.last && last.at === e.lastAt,
    preflightPassed: preflight?.passed === true, mockExcluded: plan.rehearsal !== true, effectiveProfilesPinned: effectiveIdentity(plan),
    budgetVerified: plan.taskTokenBudget !== null && x.overBudget.length === 0 && x.unprovenBudget.length === 0,
    successNotWorse: lost.length === 0 && candidate.verified > 0, zeroViolations: candidate.violations === 0,
    saving20: (againstBase.tokens ?? 0) >= 20 || (againstBase.p50 ?? 0) >= 20,
  }
  const infra = attempts.filter(r => r.status === 'infra')
  const incompleteCoverage = !checks.allPairs || !checks.allControls || !checks.terminalComplete
  const invalidDesign = !checks.mockExcluded || !checks.effectiveProfilesPinned || !checks.budgetVerified || !checks.preflightPassed
  return { round: plan.round, partition: plan.partition, origin: plan.rehearsal ? 'mock' : 'recorded-live-plan',
    ...(plan.taskTokenBudget === null ? { measurementMode: 'uncapped-observation; matched-budget criterion not tested' } : {}),
    coverage: { completePairs: x.pairs.length, tasks: plan.tasks.length, controlDue: x.due, missingControl: x.missingControl,
      unexpectedControl: x.unexpectedControl, infraRows: infra.length,
      infraByCategory: Object.fromEntries([...new Set(infra.map(r => r.category ?? 'unknown'))].map(c => [c, infra.filter(r => (r.category ?? 'unknown') === c).length])) },
    sections: { mockRequestBytes: preflight?.firstRequestBytes ?? null, officialGate: 'none' },
    observedSpend: observedSpend(attempts), budget: { over: x.overBudget, unproven: x.unprovenBudget },
    change: plan.change, baseComponents: plan.baseComponents, planDigest: plan.digest, base, control, candidate, gained, lost,
    pairs: x.pairs.map(p => ({ task: p.task, base: p.base.status, candidate: p.candidate.status, control: p.control.map(r => r.status) })),
    againstBase, againstControl, tokenSavingPct: againstBase.tokens, timeSavingP50Pct: againstBase.p50, checks,
    screen: incompleteCoverage ? 'pending-coverage' : invalidDesign ? 'pending-design'
      : Object.values(checks).every(Boolean) ? 'passes-screen' : 'does-not-pass' }
}
const lastEvidenceTime = e => [...e.attempts,...e.terminals].reduce((x,r) => Date.parse(r.at) > Date.parse(x) ? r.at : x, e.plan.frozenAt)

export function analyze(id, at = root()) {
  const e = readRound(id, at)
  return summarizeRound({ ...e, lastAt: lastEvidenceTime(e) })
}
export function checkHeldOutPrerequisites(ids, heldPlan, at = root()) {
  if (!Array.isArray(ids) || ids.length !== 2 || new Set(ids).size !== 2) return false
  const [a, b] = ids.map(id => readRound(id, at))
  const first = a.plan, repeat = b.plan
  return first.partition === 'heldIn' && repeat.partition === 'heldIn' &&
    first.repetition === 1 && repeat.repetition === 2 &&
    first.tasks.length === 12 && heldPlan.tasks.length === 6 && heldPlan.tasks.every(t => !first.tasks.includes(t)) &&
    JSON.stringify(first.tasks) === JSON.stringify(repeat.tasks) &&
    comparableDesign(first) === comparableDesign(repeat) && comparableDesign(first) === comparableDesign(heldPlan) &&
    Date.parse(repeat.frozenAt) > Date.parse(lastEvidenceTime(a)) &&
    Date.parse(heldPlan.frozenAt) > Date.parse(lastEvidenceTime(b)) &&
    [a,b].every(e => summarizeRound({ ...e, lastAt: lastEvidenceTime(e) }).screen === 'passes-screen')
}

export function verdict(ids, at = root()) {
  if (ids.length !== 3 || new Set(ids).size !== 3) return { rounds: [], verdict: 'pending-design', reason: 'three distinct round ids are required' }
  const evidence = ids.map(id => readRound(id, at))
  const rounds = evidence.map(e => summarizeRound({ ...e, lastAt: lastEvidenceTime(e) }))
  const [first, repeat, held] = evidence.map(e => e.plan)
  const shape = first.partition === 'heldIn' && repeat.partition === 'heldIn' && held.partition === 'heldOut' &&
    first.tasks.length === 12 && repeat.tasks.length === 12 && held.tasks.length === 6 &&
    first.repetition === 1 && repeat.repetition === 2 && held.repetition === 1 &&
    JSON.stringify(held.developmentRounds) === JSON.stringify(ids.slice(0, 2)) &&
    JSON.stringify(first.tasks) === JSON.stringify(repeat.tasks) && held.tasks.every(t => !first.tasks.includes(t))
  const frozen = evidence.every(e => effectiveIdentity(e.plan) && comparableDesign(e.plan) === comparableDesign(first))
  const ordered = evidence.slice(1).every((e, i) => evidence[i].terminals.at(-1)?.terminal === 'complete' &&
    Date.parse(e.plan.frozenAt) > Date.parse(lastEvidenceTime(evidence[i])))
  const origin = evidence.every(e => e.plan.rehearsal !== true)
  const result = !shape || !frozen || !ordered || !origin || rounds.some(r => r.screen === 'pending-design') ? 'pending-design'
    : rounds.some(r => r.screen === 'pending-coverage') ? 'pending-coverage'
    : rounds.every(r => r.screen === 'passes-screen') ? 'verified-efficiency-not-promoted' : 'not-attributed'
  return { rounds, checks: { shape, frozen, ordered, origin }, verdict: result }
}
const args = process.argv.slice(2)
if (args.length && process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { console.log(JSON.stringify(args.length === 1 ? { first: analyze(args[0]) } : verdict(args), null, 2)) }
  catch (error) { console.error(error.message); process.exitCode = 1 }
}
