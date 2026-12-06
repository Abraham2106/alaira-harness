// Analyze one efficiency round against its pre-registered criterion (alaira/docs/EFICIENCIA-PROTOCOLO.md).
//   node alaira/efficiency-report.mjs <round-id> [<repeat-round-id>]
// Uses only complete pairs (base attempt 1 and candidate attempt 1, complete cost and audit, same plan digest).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = process.env.ALAIRA_ROOT ?? process.cwd()
const pct = (a, b) => b ? +((1 - a / b) * 100).toFixed(1) : null
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))] : null }

export function analyze(id) {
  const dir = join(root, '.runtime/efficiency', id)
  const plan = JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8'))
  const rows = readFileSync(join(dir, 'receipts.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
    .filter(r => r.planDigest === plan.planDigest && r.task && r.status !== 'infra' && r.cost?.complete && r.policyAudit?.state === 'complete')
  const get = (t, arm, n) => rows.filter(r => r.task === t && r.arm === arm && r.attempt === n).at(-1)
  const pairs = plan.tasks.filter(t => get(t, 'base', 1) && get(t, 'candidate', 1))
  const arm = (pick) => {
    const rs = pairs.flatMap(pick).filter(Boolean)
    const verified = pairs.filter(t => pick(t).some(r => r?.status === 'pass')).length
    const sum = k => rs.reduce((a, r) => a + (k === 'total' ? r.cost.total : r.usage[k]), 0)
    const total = sum('total')
    return { verified, of: pairs.length, calls: rs.reduce((a, r) => a + r.cost.modelCalls, 0), violations: rs.reduce((a, r) => a + r.policyAudit.violations, 0),
      tokens: { input: sum('inputTokens'), output: sum('outputTokens'), total },
      perVerified: verified ? { input: Math.round(sum('inputTokens') / verified), output: Math.round(sum('outputTokens') / verified), total: Math.round(total / verified) } : null,
      wallMs: { p50: q(pairs.map(t => pick(t).reduce((a, r) => a + (r?.wallMs ?? 0), 0)), 0.5), p95: q(pairs.map(t => pick(t).reduce((a, r) => a + (r?.wallMs ?? 0), 0)), 0.95) } }
  }
  const base = arm(t => [get(t, 'base', 1)])
  const control = arm(t => [get(t, 'base', 1), get(t, 'base', 2)])
  const candidate = arm(t => [get(t, 'candidate', 1)])
  const tokenSaving = pct(candidate.perVerified?.total, base.perVerified?.total)
  const timeSaving = pct(candidate.wallMs.p50, base.wallMs.p50)
  const checks = {
    allPairs: pairs.length === plan.tasks.length,
    successNotWorse: candidate.verified >= base.verified && candidate.verified >= control.verified,
    zeroViolations: candidate.violations === 0,
    saving20: (tokenSaving ?? 0) >= 20 || (timeSaving ?? 0) >= 20,
  }
  return { round: id, partition: plan.partition, change: plan.change, baseComponents: plan.baseComponents, planDigest: plan.planDigest,
    pairs: `${pairs.length}/${plan.tasks.length}`, base, control, candidate, tokenSavingPct: tokenSaving, timeSavingP50Pct: timeSaving, checks,
    screen: Object.values(checks).every(Boolean) ? 'passes-screen' : 'does-not-pass' }
}

const [a, b] = process.argv.slice(2)
if (a && process.argv[1] === fileURLToPath(import.meta.url)) {
  const first = analyze(a)
  const out = { first }
  if (b) {
    out.repeat = analyze(b)
    out.verdict = first.screen === 'passes-screen' && out.repeat.screen === 'passes-screen'
      ? 'verified-efficiency-not-promoted' : 'not-attributed'
  }
  console.log(JSON.stringify(out, null, 2))
}
