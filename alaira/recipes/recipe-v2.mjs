// Recipe v2: declarative harness components (userland/harness/components.json) gated by model-profile traits and
// backed by efficiency-round evidence. Offline only: never loads a key, starts inference or changes an active profile.
//   node alaira/recipes/recipe-v2.mjs <profile|apply|verify|update> --model <tinsel|nemotron>
// profile: traits from the model's base-arm efficiency receipts (development partition only) → recipes/<m>/profile.v2.json
// apply:   frozen transfer candidate = components whose evidence is verified on another model AND whose trait condition
//          holds on this profile. Writes recipes/<m>/transfer-candidate.json with its digest. Never activates anything.
// verify:  three arms (base, frozen transfer, reoptimized) from efficiency receipts on the same tasks; reports what is missing.
// update:  per-component classification from (gain on Tinsel) − (gain on the other model), only when both are measured.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyze, verdict } from '../efficiency-report.mjs'
import { loadRound } from '../eficiencia/round/evidence.mjs'

const root = process.env.ALAIRA_ROOT ?? fileURLToPath(new URL('../../', import.meta.url))
const MODELS = { tinsel: 'stealth/tinsel-alpha', nemotron: 'nvidia/nemotron-3.5-lightning:free' }
const sha = s => createHash('sha256').update(s).digest('hex')
const readJson = p => JSON.parse(readFileSync(join(root, p), 'utf8'))
const recipePath = 'alaira/recipes/tinsel/recipe.v2.json'

/** Pure: traits from base-arm receipts of development rounds. */
export function profileFrom(receipts, model) {
  const base = receipts.filter(r => r.arm === 'base' && r.attempt === 1 && r.cost?.complete && r.policyAudit?.state === 'complete')
  if (base.length === 0) return { model, status: 'no-development-receipts', traits: null }
  const sum = f => base.reduce((a, r) => a + f(r), 0)
  const verified = base.filter(r => r.status === 'pass').length
  const input = sum(r => r.usage?.inputTokens ?? 0), output = sum(r => r.usage?.outputTokens ?? 0), calls = sum(r => r.cost.modelCalls)
  return { model, status: 'measured', tasks: base.length, traits: {
    verifiedShare: +(verified / base.length).toFixed(3),
    callsPerTask: +(calls / base.length).toFixed(2),
    inputTokensPerCall: Math.round(input / Math.max(calls, 1)),
    outputShare: +(output / Math.max(input + output, 1)).toFixed(4),
    violationsPerTask: +(sum(r => r.policyAudit.violations) / base.length).toFixed(3),
  } }
}

const holds = (when, traits) => traits !== null && Object.entries(when).every(([k, rule]) =>
  typeof traits[k] === 'number' && (rule.min === undefined || traits[k] >= rule.min) && (rule.max === undefined || traits[k] <= rule.max))

/** Pure: frozen transfer selection. Only components verified on at least one model are eligible. */
export function selectTransfer(recipe, profile, supports = () => false) {
  const chosen = recipe.components.filter(c => c.evidence.verifiedOn.length > 0 && supports(c) && holds(c.when, profile.traits))
  const components = Object.assign({}, ...chosen.map(c => c.component))
  const body = { recipe: sha(JSON.stringify(recipe)), profile: sha(JSON.stringify(profile)), components, chosen: chosen.map(c => c.id) }
  return { ...body, digest: sha(JSON.stringify(body)), active: false }
}

/** Pure: classification from the interaction of measured gains (percent token saving per verified task). */
export function classify(gainTinsel, gainOther, conditional) {
  if (gainTinsel === null || gainOther === null) return null
  if (gainTinsel >= 20 && gainOther >= 20) return 'transfers-to-nemotron'
  if (gainTinsel >= 20 && conditional) return 'conditional'
  if (gainTinsel >= 20) return 'tinsel-specific'
  return 'no-verified-gain'
}

function receiptsFor(model) {
  const dir = join(root, '.runtime/efficiency')
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter(id => existsSync(join(dir, id, 'plan.json'))).flatMap(id => {
    const identity = JSON.parse(readFileSync(join(dir, id, 'plan.json'), 'utf8'))
    // Scan metadata only until the partition and origin are allowed.
    if (identity.model !== model || identity.partition !== 'heldIn' || identity.rehearsal) return []
    return [...loadRound(join(dir, id), id).complete.values()]
  })
}

export function componentSupport(component, at = root) {
  const ids = component.evidence.rounds
  if (!Array.isArray(ids) || ids.length !== 3 || !ids.every(id => typeof id === 'string' && /^[a-z0-9-]{1,40}$/.test(id) && existsSync(join(at, '.runtime/efficiency', id, 'plan.json')))) return null
  const proof = verdict(ids, at)
  if (proof.verdict !== 'verified-efficiency-not-promoted' ||
      !proof.rounds.every(r => JSON.stringify(r.change) === JSON.stringify(component.component))) return null
  const model = loadRound(join(at, '.runtime/efficiency', ids[0]), ids[0]).plan.model
  if (!component.evidence.verifiedOn.includes(model)) return null
  return { model, planDigests: proof.rounds.map(r => r.planDigest) }
}

export function run([cmd, flag, alias]) {
  if (!['profile', 'apply', 'verify', 'update'].includes(cmd) || flag !== '--model' || !MODELS[alias]) {
    return { code: 2, result: { error: 'usage: recipe-v2.mjs <profile|apply|verify|update> --model <tinsel|nemotron>' } }
  }
  const model = MODELS[alias], recipe = readJson(recipePath)
  const profilePath = `alaira/recipes/${alias}/profile.v2.json`
  if (cmd === 'profile') {
    const profile = profileFrom(receiptsFor(model), model)
    writeFileSync(join(root, profilePath), JSON.stringify(profile, null, 2) + '\n')
    return { code: 0, result: profile }
  }
  if (cmd === 'apply') {
    if (!existsSync(join(root, profilePath))) return { code: 1, result: { error: 'run profile first' } }
    const source = new Map(recipe.components.map(c => [c.id, componentSupport(c)]))
    const selection = selectTransfer(recipe, readJson(profilePath), c => {
      const evidence = source.get(c.id)
      return evidence !== null && evidence.model !== model
    })
    const provenance = Object.fromEntries(selection.chosen.map(id => [id, source.get(id)]))
    const { digest: _selectionDigest, ...body } = selection
    const frozen = { ...body, provenance, digest: sha(JSON.stringify({ ...body, provenance })) }
    writeFileSync(join(root, `alaira/recipes/${alias}/transfer-candidate.json`), JSON.stringify(frozen, null, 2) + '\n')
    return { code: 0, result: frozen }
  }
  if (cmd === 'verify') {
    const arms = Object.fromEntries(['base-vs-transfer', 'base-vs-reoptimized'].map(a => {
      const id = `${alias}-${a}`
      return [a, existsSync(join(root, '.runtime/efficiency', id, 'plan.json')) ? analyze(id) : { status: 'not-measured', round: id }]
    }))
    return { code: 0, result: { model, arms, note: 'Arms a (base), b (frozen transfer) and c (reoptimized) share tasks and budget; see EFICIENCIA-PROTOCOLO.md.' } }
  }
  const updated = { ...recipe, components: recipe.components.map(c => ({ ...c, evidence: { ...c.evidence,
    classification: classify(c.evidence.gainPct.tinsel ?? null, c.evidence.gainPct.nemotron ?? null, Object.keys(c.when).length > 0) } })) }
  writeFileSync(join(root, recipePath), JSON.stringify(updated, null, 2) + '\n')
  return { code: 0, result: updated.components.map(c => ({ id: c.id, classification: c.evidence.classification })) }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { code, result } = run(process.argv.slice(2))
  ;(code === 0 ? process.stdout : process.stderr).write(JSON.stringify(result, null, 2) + '\n')
  process.exitCode = code
}
