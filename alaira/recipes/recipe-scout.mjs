import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { applyRecipe } from './apply.mjs'

/** Profile one completed, development-only baseline, never use candidate metrics to activate its own recipe. */
export function profileScout(events) {
  const [plan, ...records] = events
  if (plan?.experiment !== 'development-only-scout' || typeof plan.route?.model !== 'string' ||
      !/^[a-f0-9]{64}$/.test(plan.inputBoundaryDigest ?? '') ||
      records.at(-1)?.terminal !== 'complete') throw Error('A completed local development-only scout is required')
  const ids = new Set(plan.tasks.map(t => t.id))
  const unique = new Map()
  for (const r of records.slice(0,-1)) {
    if (!ids.has(r.task) || (r.arm !== 'base' && r.arm !== 'target')) throw Error('Invalid receipt identity')
    if (r.arm !== 'base') continue
    if (unique.has(r.task)) throw Error('Repeated baseline observation')
    if (!r.cost?.complete || !r.usage || r.policyAudit?.state !== 'complete' ||
        !['pass','fail'].includes(r.status)) throw Error('Incomplete baseline metering or audit')
    if (r.usage.inputTokens + r.usage.outputTokens !== r.cost.total) throw Error('Inconsistent baseline token split')
    unique.set(r.task,r)
  }
  if (!ids.size || unique.size !== ids.size) throw Error('Missing baseline tasks')
  const rows = [...unique.values()]
  const sum = fn => rows.reduce((n,row)=>n+fn(row),0)
  const observed = rows.filter(row=>row.toolObservation && !row.toolObservation.incomplete)
  const byTool = observed.length === rows.length ? Object.fromEntries(
    ['read','glob','grep','other'].flatMap(name => {
      const summaries = observed.flatMap(row => row.toolObservation.toolCounts?.[name] ?? [])
      const count = field => summaries.reduce((n,stats)=>n+(stats[field] ?? 0),0)
      return summaries.length ? [[name, { calls:count('calls'), errors:count('errors'),
        textOutputBytes:count('outputBytes'), sumToolMs:count('wallMs') }]] : []
    }),
  ) : null
  return {
    profile: {
      schemaVersion:1, model:plan.route.model, partition:'development',
      evidence:'completed local scout, baseline arm only',
      metrics:{attempted:rows.length, verified:rows.filter(r=>r.status==='pass').length,
        modelCalls:sum(r=>r.cost.modelCalls), inputTokens:sum(r=>r.usage.inputTokens),
        outputTokens:sum(r=>r.usage.outputTokens)},
      unavailable:['toolSyntax','adapterFidelity','prefixTokens', ...(observed.length===rows.length?[]:['toolFailures','repetition'])],
    },
    telemetry: {
      wallMs: rows.map(r=>r.wallMs), toolObservations:observed.length,
      violations:sum(r=>r.policyAudit.violations), byTool,
      toolCalls:observed.length===rows.length ? sum(r=>r.toolObservation.calls) : null,
      toolErrors:observed.length===rows.length ? sum(r=>r.toolObservation.errors) : null,
      identicalRepeats:observed.length===rows.length ? sum(r=>r.toolObservation.repeats) : null,
    },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [op,path,recipePath] = process.argv.slice(2)
  if (!path || !['profile','apply'].includes(op)) throw Error('Usage: recipe-scout.mjs profile <receipts.jsonl> | apply <profile.json> <recipe.yaml>')
  const input = readFileSync(path,'utf8')
  if (op === 'profile') console.log(JSON.stringify(profileScout(input.trim().split(/\r?\n/).map(JSON.parse)),null,2))
  else {
    if (!recipePath) throw Error('Pass the versioned recipe')
    const data = JSON.parse(input)
    console.log(JSON.stringify(applyRecipe(JSON.parse(readFileSync(recipePath,'utf8')),
      data.profile ?? data, {experimental:true}),null,2))
  }
}
