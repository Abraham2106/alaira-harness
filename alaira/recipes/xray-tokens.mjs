// Token X-ray of finished campaigns, from stored receipts only (no provider calls, no task bodies).
//   node alaira/recipes/xray-tokens.mjs
// Ambient context per request (inherited AGENTS.md + skill catalog + skill tool) is estimated from one paired
// observation: the same task (ah-chain-01-canary), same call count (6), with and without the context boundary
// (scout-tinsel-lean1 base vs scout-tinsel-cleanlean1 base). It is an estimate, labelled as such in the output.
import { DatabaseSync } from 'node:sqlite'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = process.env.ALAIRA_ROOT ?? process.cwd()
const runs = join(root, '.runtime/campaigns')
const receipt = (dir, arm, task) => readFileSync(join(runs, dir, 'receipts.jsonl'), 'utf8').trim().split('\n')
  .map(l => JSON.parse(l)).find(r => r.arm === arm && r.task === task)
const withAmbient = receipt('scout-tinsel-lean1', 'base', 'ah-chain-01-canary')
const without = receipt('scout-tinsel-cleanlean1', 'base', 'ah-chain-01-canary')
if (withAmbient.cost.modelCalls !== without.cost.modelCalls) throw Error('paired anchor needs equal call counts')
const ambientPerCall = Math.round((withAmbient.usage.inputTokens - without.usage.inputTokens) / withAmbient.cost.modelCalls)

const report = { ambientPerCallEstimate: ambientPerCall,
  anchor: { task: 'ah-chain-01-canary', calls: without.cost.modelCalls, inputWith: withAmbient.usage.inputTokens, inputWithout: without.usage.inputTokens },
  campaigns: [] }
for (const id of ['dsh-api-v1-r1', 'dsh-api-v1-hard-r1', 'dsh-api-v1-mix-r1']) {
  const dir = join(runs, id, 'evaluator/campaigns', id)
  if (!existsSync(join(dir, 'evidence.sqlite'))) continue
  const db = new DatabaseSync(join(dir, 'evidence.sqlite'), { readOnly: true })
  const rows = db.prepare('select evaluation_id, status, cost, usage, policy_audit from observations').all()
  db.close()
  const byEval = new Map()
  for (const r of rows) {
    const e = byEval.get(r.evaluation_id) ?? { tasks: 0, verified: 0, complete: 0, calls: 0, input: 0, output: 0, total: 0, violations: 0 }
    const cost = JSON.parse(r.cost ?? 'null'), usage = JSON.parse(r.usage ?? 'null'), audit = JSON.parse(r.policy_audit ?? 'null')
    e.tasks++; e.verified += r.status === 'pass'
    if (cost?.complete && usage) { e.complete++; e.calls += cost.modelCalls; e.total += cost.total; e.input += usage.inputTokens; e.output += usage.outputTokens }
    e.violations += audit?.violations ?? 0
    byEval.set(r.evaluation_id, e)
  }
  for (const [evaluation, e] of byEval) {
    if (e.complete !== e.tasks) { report.campaigns.push({ campaign: id, evaluation: evaluation.slice(-8), incomplete: `${e.complete}/${e.tasks} complete costs` }); continue }
    const ambient = e.calls * ambientPerCall
    report.campaigns.push({ campaign: id, evaluation: evaluation.slice(-8), verified: `${e.verified}/${e.tasks}`, violations: e.violations,
      calls: e.calls, tokens: { input: e.input, output: e.output, total: e.total },
      tokensPerVerified: e.verified ? Math.round(e.total / e.verified) : null,
      estimate: { ambientContext: ambient, ambientShare: +(ambient / e.total).toFixed(3), outputShare: +(e.output / e.total).toFixed(4),
        restInputPerCall: Math.round((e.input - ambient) / e.calls) } })
  }
}
console.log(JSON.stringify(report, null, 2))
