import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readMixAttemptReceipts } from '../eficiencia/round/attempt-receipt.ts'

const hash = value => createHash('sha256').update(value).digest('hex')
const nat = value => Number.isSafeInteger(value) && value >= 0
const knownDigest = 'eb25df9903da45e75a451d1cfb2888b0037f1991f2ad2a9c6674ef7c4345693c'
const paths = ['mix-approved-baseline-v1', 'mix-approved-baseline-after-daily-v1']
const json = path => JSON.parse(readFileSync(path, 'utf8'))
const jsonl = path => existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/).filter(s => s.trim()).map(s => JSON.parse(s)) : []
const required = (value, why) => { if (!value) throw new Error(why) }

export function summarizeReservations(rows, identity, cap, {settleBeforeNext=false}={}) {
  const entries = new Map()
  let settled = 0, reservedUnsettled = 0, incongruent = false
  for (const row of rows) {
    required(row.identity === identity && row.cap === cap && nat(row.id) && row.id > 0, 'token receipt identity mismatch')
    if (row.type === 'reserve') {
      required(row.id === entries.size + 1 && nat(row.bound) && row.bound > 0 && !incongruent &&
        (settleBeforeNext ? reservedUnsettled===0 && settled<cap : settled + reservedUnsettled + row.bound <= cap), 'invalid token reservation')
      entries.set(row.id, { bound: row.bound, settled: false })
      reservedUnsettled += row.bound
    } else {
      const entry = entries.get(row.id)
      required(row.type === 'settle' && entry && !entry.settled && nat(row.total), 'invalid or duplicate token settlement')
      entry.settled = true
      reservedUnsettled -= entry.bound
      settled += row.total
      incongruent ||= row.total > entry.bound
    }
  }
  return { settled, reservedUnsettled, unsettledRequests: [...entries.values()].filter(r => !r.settled).length,
    reserveCount: entries.size, incongruent:incongruent || (settleBeforeNext && settled>cap) }
}

export function baselineReport(campaigns, expectedDigest = knownDigest) {
  const { digest, ...manifest } = json(join(campaigns, 'mix-baseline-disclosure.draft.json'))
  required(digest === expectedDigest && hash(JSON.stringify(manifest)) === digest &&
    manifest.stage === 'baseline-held-in-only' && manifest.tasks.length === 12, 'approval manifest mismatch')
  const ordered = manifest.tasks.map(t => t.id), ids = new Set(ordered)
  required(ids.size === 12 && ordered.every(id => typeof id === 'string' && /^[a-z0-9-]+$/.test(id)), 'invalid approved task set')
  const merged = new Map(), windows = []
  const traffic = { responses: 0, quota429: 0, localBlocks: 0, noProviderResponse: 0 }
  for (const name of paths) {
    const dir = join(campaigns, name), planPath = join(dir, 'plan.json')
    if (!existsSync(planPath)) continue
    const p = json(planPath)
    required(p.digest === digest && p.live === true && p.cases === 12 && p.cap === 1_180_000 && /^[0-9a-f]{64}$/.test(p.identity), 'live plan identity mismatch')
    const attemptPath = join(dir, 'attempts.jsonl')
    const attempts = existsSync(attemptPath) ? readMixAttemptReceipts(attemptPath) : []
    const egress = jsonl(join(dir, 'egress.jsonl'))
    required(egress.every(x => ids.has(x.task) && x.arm === 'base'), 'provider log contains a task outside the approved phase')
    for (const x of egress) {
      if (x.decision === 'blocked') traffic.localBlocks++
      if (x.decision === 'forwarded') {
        if (nat(x.status)) traffic.responses++
        else traffic.noProviderResponse++
        if (x.status === 429) traffic.quota429++
      }
    }
    for (const row of attempts) required(row.live === true && row.identity === p.identity && ids.has(row.task), 'attempt receipt identity mismatch')
    for (const task of ordered) {
      const rows = attempts.filter(x=>x.task===task)
      const dispatches = egress.filter(x=>x.task===task && x.decision==='forwarded')
      const meter = summarizeReservations(jsonl(join(dir, task+'.tokens.jsonl')),hash(p.identity+task),p.cap)
      const completed = rows.filter(r=>r.complete)
      if (!rows.length && !dispatches.length && !meter.reserveCount) continue
      required(completed.length <= 1 && !merged.has(task), 'duplicate task across live windows')
      const last = rows.at(-1)
      required(!completed.length || (completed[0]===last && ['pass','fail'].includes(last.status) &&
        last.cost?.complete === true && nat(last.violations) && meter.unsettledRequests===0 && !meter.incongruent),
      'completed receipt has inconsistent settlement')
      const prior = rows.at(-2)
      const priorCharge = !prior ? 0 : prior.budget?.unsettled===0 && !prior.budget?.discrepant ? prior.budget?.charged : null
      const sameTotal = completed.length ? nat(priorCharge) && nat(last.cost.total) &&
        meter.settled === priorCharge + last.cost.total &&
        (!last.budget || (last.budget.unsettled===0 && !last.budget.discrepant && last.budget.charged===meter.settled)) : null
      merged.set(task,{window:name, state:completed.length && sameTotal ? last.status : 'pending', at:last?.at ?? null,
        providerResponses:dispatches.filter(x=>nat(x.status)).length, rateLimit:last?.rateLimit ?? null,
        accountingMatched:sameTotal, auditViolations:completed.length ? last.violations : null, ...meter})
    }
    windows.push({name, attempts:attempts.length})
  }
  const tasks = ordered.map(id => ({id,...(merged.get(id) ?? {state:'not-started'})}))
  const pass = tasks.filter(t=>t.state==='pass').length, fail = tasks.filter(t=>t.state==='fail').length
  const sum = key => tasks.reduce((n,x)=>n+(x[key]??0),0)
  return {phase:'baseline-held-in-only', officialVerdict:null, tasksExpected:ordered.length, completed:pass+fail, pass, fail,
    notStarted:tasks.filter(t=>t.state==='not-started').length, traffic,
    usage:{knownTokens:sum('settled'), unconfirmedReservationCeiling:sum('reservedUnsettled'),
      requestsWithoutSettlement:sum('unsettledRequests')}, windows, tasks }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { console.log(JSON.stringify(baselineReport(resolve(process.argv[2] ?? '.runtime/campaigns')),null,2)) }
  catch (error) { console.error(error.message); process.exitCode = 1 }
}
