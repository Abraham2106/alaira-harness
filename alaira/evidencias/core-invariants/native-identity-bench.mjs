// Compare the actual exported fence from two isolated source trees with the same host callbacks.
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [old, current] = await Promise.all(process.argv.slice(2,4).map(root =>
  import(pathToFileURL(join(resolve(root), 'alaira-core/src/tasks/campaign-evaluator.ts')).href)))
const iterations = Number(process.argv[4] ?? 100_000)
const sha = char => char.repeat(64)
const full = { source: 'artifact-sha256', engine: 'llamacpp', digest: sha('a'), version: '1.0', device: 'CPU' }
const variants = [
  undefined,
  {},
  ...[full,
    { source: 'artifact-set-sha256', engine: 'llamacpp', digest: sha('b') },
    { source: 'manifest-sha256', engine: 'local', digest: sha('c'), version: '1.1' },
    { source: 'provider-reported', engine: 'loopback' },
    { source: 'provider-reported', engine: 'loopback', digest: sha('d'), device: 'CPU' },
  ].map(identity => ({ identity })),
]
const cases = variants.map((which,index) => {
  const state = { calls: 0, identity: which?.identity }
  const driver = which === undefined ? {} : { async resolveNativeModelIdentity() {
    state.calls++
    return state.identity === undefined ? undefined : { ...state.identity }
  } }
  return { driver, state, original: state.identity, label: index === 0 ? 'no-resolver' : index === 1 ? 'undefined' : which.identity.source }
})
const signal = new AbortController().signal
for (const row of cases) {
  row.pinned = await old.resolveCampaignModelIdentity(row.driver,'fixture','fixture',signal)
  assert.deepEqual(await current.resolveCampaignModelIdentity(row.driver,'fixture','fixture',signal), row.pinned)
}
const classify = async (side,row) => {
  try { await side.assertCampaignModelIdentityPinned(row.pinned,row.driver,'fixture','fixture',signal); return 'allow' }
  catch (e) { return e.code ?? 'invalid' }
}
let comparisons = 0
for (const row of cases.slice(1)) {
  const unknown = { source: 'provider-reported', engine: 'in-memory' }
  for (const identity of [undefined, {source:'requested-only'}, ...cases.slice(2).map(x=>x.original),
    ...Object.entries({ engine:'other', digest:sha('d'), version:'2', device:'GPU', source:'invalid', extra:'x' })
      .map(([key,value]) => ({ ...(row.original ?? unknown), [key]:value })),
    ...Object.keys(row.original ?? unknown).map(key => Object.fromEntries(Object.entries(row.original ?? unknown).filter(([k]) => k!==key)))]) {
    row.state.identity = identity
    assert.equal(await classify(current,row),await classify(old,row))
    comparisons++
  }
  row.state.identity = row.original
}
async function test(side,count) {
  for (const row of cases) row.state.calls = 0
  const started = performance.now()
  for (let i=0;i<count;i++) {
    const row=cases[i%cases.length]
    await side.assertCampaignModelIdentityPinned(row.pinned,row.driver,'fixture','fixture',signal)
  }
  const ms = performance.now()-started
  assert.equal(cases.reduce((sum,row)=>sum+row.state.calls,0),count-Math.ceil(count/cases.length))
  return ms
}
await test(old,10_000)
await test(current,10_000)
const samples = []
for(let i = 0; i < 5; i++) {
  let baseline, modified
  if(i % 2){ modified = await test(current,iterations); baseline=await test(old,iterations) }
  else { baseline=await test(old,iterations); modified=await test(current,iterations) }
  samples.push({baseline,modified})
}
const median = values => [...values].sort((a,b)=>a-b)[2]
const baselineMs=median(samples.map(row=>row.baseline)), modifiedMs=median(samples.map(row=>row.modified))
console.log(JSON.stringify({node:process.versions.node,iterations,comparisons,baselineMs,modifiedMs,speedup:baselineMs/modifiedMs,
  measured:'native identity validation and comparison only; same resolver invocations, no disk or model loads',realModelRuns:0,samples},null,2))
