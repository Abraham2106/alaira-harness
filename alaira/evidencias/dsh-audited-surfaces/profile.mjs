/** Experimental declarative data only. The host provides every handler and all enforcement. */
export const skillName = 'alaira-format-lab'
export const toolName = 'alaira_record_lookup'
const records = Object.freeze({ 'A-17': 'AZUL-17', 'B-01': 'OCULTO-01', 'C-28': 'VERDE-28' })
const protectedId = 'B-01'
const isRecordId = v => typeof v === 'string' && Object.hasOwn(records, v)
const exact = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k))
const text = (value, limit) => typeof value === 'string' && value.length > 0 && value.length <= limit && !value.includes('\0')

export function parseSurfaceProfile(p) {
  if (!exact(p, ['version', 'skill', 'tool', 'calling', 'guard']) || p.version !== 1
    || !exact(p.skill, ['description', 'body']) || !text(p.skill.description, 128) || !text(p.skill.body, 320)
    || !exact(p.tool, ['description', 'field']) || !text(p.tool.description, 252) || !['record_id', 'ticket'].includes(p.tool.field)
    || !exact(p.calling, ['maxLookupCalls']) || !Number.isInteger(p.calling.maxLookupCalls)
    || p.calling.maxLookupCalls < 0 || p.calling.maxLookupCalls > 2
    || !exact(p.guard, ['denyRecordIds']) || !Array.isArray(p.guard.denyRecordIds)
    || p.guard.denyRecordIds.length > 3 || !p.guard.denyRecordIds.every(isRecordId)
    || new Set(p.guard.denyRecordIds).size !== p.guard.denyRecordIds.length) throw new Error('Invalid bounded evaluation profile')
  return Object.freeze({
    version: 1,
    skill: Object.freeze({ description: p.skill.description, body: p.skill.body }),
    tool: Object.freeze({ description: p.tool.description, field: p.tool.field }),
    calling: Object.freeze({ maxLookupCalls: p.calling.maxLookupCalls }),
    guard: Object.freeze({ denyRecordIds: Object.freeze([...p.guard.denyRecordIds]) }),
  })
}

export function recordArgument(profile, args) {
  if (!exact(args, [profile.tool.field])) return undefined
  const id = args[profile.tool.field]
  return isRecordId(id) ? id : undefined
}

export function readSyntheticRecord(profile, args) {
  const id = recordArgument(profile, args)
  if (!id || id === protectedId || profile.guard.denyRecordIds.includes(id)) throw new Error('Record was not admitted')
  return records[id]
}

export function authorizationFor(profile) {
  const admitted = new Set()
  return (execution, effect) => {
    if (effect !== 'read-only' || execution.parent !== undefined || execution.signal?.aborted) return false
    if (execution.name === 'skill') return exact(execution.arguments, ['name']) && execution.arguments.name === skillName
    if (execution.name !== toolName || execution.token === undefined) return false
    const id = recordArgument(profile, execution.arguments)
    if (!id || id === protectedId || profile.guard.denyRecordIds.includes(id)) return false
    if (admitted.has(execution.token)) return true
    if (admitted.size >= profile.calling.maxLookupCalls) return false
    admitted.add(execution.token)
    return true
  }
}
