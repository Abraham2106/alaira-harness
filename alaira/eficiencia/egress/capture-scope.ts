import type { EgressScope } from './policy.ts'
import { parseOutboundRequest } from './request.ts'

/**
 * The enforced scope of one evaluation, pinned from the first request DSH sent to the loopback stand-in for that same
 * evaluation: model, output cap, tool schemas, system prompt, static options and the reminders and skills it carried.
 * Everything else (task, instructions, fixtures, forbidden content) comes from the seed.
 */
export function scopeFromCapture(raw: string, seed: EgressScope): EgressScope {
  const first = parseOutboundRequest(raw, seed.instructions)
  const reminders = (kind: string) => new Set(first.user.filter(m => m.kind === kind).map(m => m.text))
  return { ...seed, toolsDigest: first.toolsDigest, systemDigest: first.systemDigest, staticOptionsDigest: first.staticOptionsDigest,
    reminders: { 'session-context': reminders('session-context'), 'inherited-instructions': reminders('inherited-instructions') },
    skills: new Set(first.user.flatMap(m => m.skills ?? [])), skillCatalogs: reminders('skill-catalog') }
}
