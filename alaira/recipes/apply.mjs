/** Pure selection of a registered, prompt-only component from a development profile. */
const focusedReads = 'Use workspace grep first to locate the relevant records. Read only the missing evidence; avoid repeating successful searches. Verify each requested field before replying.'
const object = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
const natural = value => Number.isSafeInteger(value) && value >= 0
const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0
const check = (ok, message) => { if (!ok) throw new Error(message) }

export function applyRecipe(recipe, profile, { experimental = false } = {}) {
  check(object(recipe, ['schemaVersion', 'status', 'components']) && recipe.schemaVersion === 1
    && recipe.status === 'hypothesis' && Array.isArray(recipe.components) && recipe.components.length <= 1,
  'Unrecognized recipe format')
  check(object(profile, ['schemaVersion','model','partition','evidence','metrics','unavailable'])
    && profile.schemaVersion === 1 && profile.partition === 'development'
    && typeof profile.model === 'string', 'Profile must come from development')
  const m = profile.metrics
  check(object(m, ['attempted','verified','modelCalls','inputTokens','outputTokens'])
    && Object.values(m).every(v => v === null || natural(v)), 'Invalid profile metrics')
  if (m.verified !== null && m.attempted !== null) check(m.verified <= m.attempted, 'Invalid success denominator')
  const known = Object.values(m).every(v => v !== null)
  const total = known ? m.inputTokens + m.outputTokens : null
  if (known) check(Number.isSafeInteger(total), 'Unsafe token total')
  const activated = []
  for (const c of recipe.components) {
    check(object(c,['id','when','evidence']) && c.id === 'focused-reads', 'Unregistered adaptation')
    const w = c.when, e = c.evidence
    check(object(w,['minInputShare','minCallsPerVerified','minVerified'])
      && number(w.minInputShare) && w.minInputShare <= 1 && number(w.minCallsPerVerified)
      && natural(w.minVerified) && w.minVerified >= 1, 'Invalid activation condition')
    check(object(e,['status','classification','ablations']) && e.status === 'not-measured'
      && e.classification === null && Array.isArray(e.ablations) && e.ablations.length === 0,
    'Pilot schema cannot claim measured or transferable evidence')
    if (experimental && known && total > 0 && m.verified >= w.minVerified
      && m.inputTokens / total >= w.minInputShare
      && m.modelCalls / m.verified >= w.minCallsPerVerified) activated.push(c.id)
  }
  return { activated, promptSuffix: activated.length === 1 ? focusedReads : '' }
}
