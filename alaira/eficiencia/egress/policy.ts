/**
 * Egress policy: a request may leave the machine only if every rule passes for the task and arm in flight.
 * Rules are independent strategies over the typed request; adding one does not touch the others. Violations are
 * content-free (rule id plus a short structural reason) so they can be logged without leaking what was blocked.
 */
import { messageStrings, type MessageLocation, type OutboundRequest, type UserMessageKind } from './request.ts'
import type { FixtureIndex } from './provenance.ts'

/** Content that must never be sent, wherever it appears in the body (assistant echoes included). */
export interface ForbiddenContent {
  readonly strings: readonly string[]
  readonly patterns: readonly RegExp[]
}

/** The authorized scope of one evaluation: one task, one arm. Built by preflight, immutable afterwards. */
export interface EgressScope {
  readonly task: string
  readonly arm: 'base' | 'candidate'
  /** The task's instructions: the only free-form user message authorized. */
  readonly instructions: string
  readonly model: string
  readonly maxTokens: number | null
  readonly toolsDigest: string
  readonly staticOptionsDigest?: string
  readonly systemDigest: string
  /** Exact reminder texts this arm may send, by kind. Instructions are matched by classification against the task. */
  readonly reminders: Readonly<Partial<Record<Exclude<UserMessageKind, 'instructions' | 'skill-catalog' | 'unknown'>, ReadonlySet<string>>>>
  /** Skill identifiers this arm may list in its skill catalog. */
  readonly skills: ReadonlySet<string>
  readonly skillCatalogs?: ReadonlySet<string>
  /** Exact `skill` tool results this arm may send: the rendered instructions of its profile's own skills. */
  readonly skillResults?: ReadonlySet<string>
  /** The caller may reserve a conservative upper bound before each dispatch. */
  readonly reserveGeneration?: (request: OutboundRequest) => boolean
  readonly projectRequest?: (raw: string) => string
  readonly meterGeneration?: (request: OutboundRequest) => ((total?: number, status?: number) => void) | null
  readonly fixtures: FixtureIndex
  readonly forbidden: ForbiddenContent
}

export interface Violation { readonly rule: string, readonly reason: string }

type ForbiddenMatch = { readonly index: number, readonly patternSource?: string }
export interface BlockMatch {
  readonly rule: 'forbidden-content' | 'tool-provenance'
  readonly forbidden?: ForbiddenMatch
  readonly location: MessageLocation | null
  readonly text: string
  readonly start: number
  readonly length: number
}

type ObserveBlockMatch = (match: BlockMatch) => void

export interface EgressRule {
  readonly id: string
  check(request: OutboundRequest, scope: EgressScope, observe?: ObserveBlockMatch): readonly Violation[]
}

type FindMatch = (text: string) => { start: number, length: number } | undefined

function literalMatcher(value: string): FindMatch {
  const quoted = JSON.stringify(value).slice(1, -1)
  return text => {
    const plain = text.indexOf(value)
    if (plain !== -1) return { start: plain, length: value.length }
    const escaped = text.indexOf(quoted)
    if (escaped !== -1) return { start: escaped, length: quoted.length }
  }
}

/** Detect literals nested in a JSON-quoted reminder as well as plain decoded messages. */
export function containsForbiddenLiteral(request: OutboundRequest, value: string): boolean {
  return [request.raw, ...request.decoded].some(literalMatcher(value))
}

function forbiddenViolation(request: OutboundRequest, scope: EgressScope, find: FindMatch, forbidden: ForbiddenMatch, observe?: ObserveBlockMatch): Violation[] {
  for (const text of [request.raw, ...request.decoded]) {
    const hit = find(text)
    if (!hit) continue
    if (observe) {
      let match: BlockMatch = { rule: 'forbidden-content', forbidden, text, location: null, ...hit }
      for (const source of messageStrings(request.raw, scope.instructions)) {
        const messageHit = find(source.text)
        if (!messageHit) continue
        match = { ...match, ...source, ...messageHit }
        break
      }
      observe(match)
    }
    return [violation('forbidden-content', `forbidden ${forbidden.patternSource === undefined ? 'string' : 'pattern'} #${forbidden.index}`)]
  }
  return []
}

const violation = (rule: string, reason: string): Violation => ({ rule, reason })

export const frozenGeneration: EgressRule = {
  id: 'frozen-generation',
  check: (r, s) => [
    ...(r.model === s.model ? [] : [violation('frozen-generation', 'model differs from the frozen plan')]),
    ...(s.staticOptionsDigest === undefined || r.staticOptionsDigest === s.staticOptionsDigest ? [] : [violation('frozen-generation', 'request options differ from preflight')]),
    ...(r.maxTokens === s.maxTokens ? [] : [violation('frozen-generation', 'output cap differs from the frozen plan')]),
  ],
}

export const frozenHarness: EgressRule = {
  id: 'frozen-harness',
  check: (r, s) => [
    ...(r.toolsDigest === s.toolsDigest ? [] : [violation('frozen-harness', 'tool list differs from preflight')]),
    ...(r.systemDigest === s.systemDigest ? [] : [violation('frozen-harness', 'system prompt differs from preflight')]),
  ],
}

export const userMessagesInScope: EgressRule = {
  id: 'user-messages',
  check: (r, s) => r.user.flatMap((message, index) => {
    switch (message.kind) {
      case 'instructions': return []
      case 'skill-catalog': {
        if (s.skillCatalogs !== undefined && !s.skillCatalogs.has(message.text)) {
          return [violation('user-messages', 'skill catalog text differs from the authorized version')]
        }
        const extra = (message.skills ?? []).filter(skill => !s.skills.has(skill))
        return extra.length ? [violation('user-messages', `message ${index}: ${extra.length} skill(s) outside the arm's catalog`)] : []
      }
      case 'unknown': return [violation('user-messages', `message ${index}: unrecognized user message`)]
      default:
        return s.reminders[message.kind]?.has(message.text) ? []
          : [violation('user-messages', `message ${index}: ${message.kind} not authorized for this arm`)]
    }
  }),
}

export const toolResultProvenance: EgressRule = {
  id: 'tool-provenance',
  check: (r, s, observe) => r.toolResults.flatMap((result, index) => {
    const call = r.toolResultCalls?.[index]
    // A loaded profile skill is authorized whole: byte-equal to its rendering, answering a `skill` call.
    if (call?.tool === 'skill' && s.skillResults?.has(result)) return []
    const foreign = s.fixtures.foreignLines(result)
    if (!foreign.length) return []
    const kind = s.fixtures.resultClass(result)
    if (observe) {
      const line = foreign[0]!
      const start = result.indexOf(line)
      observe({ rule: 'tool-provenance', location: { role: 'tool', kind, index: r.toolResultMessageIndexes[index]! },
        text: start === -1 ? line : result, start: Math.max(0, start), length: line.length })
    }
    return [violation('tool-provenance', `tool result ${index} (tool ${call?.tool ?? 'unknown'}, call ${call?.callId ?? '?'}, class ${kind}): ${foreign.length} line(s) not derived from the task's fixtures`)]
  }),
}

export const noForbiddenContent: EgressRule = {
  id: 'forbidden-content',
  check: (r, s, observe) => [
    // Checked on decoded values (no JSON escaping can hide a match) and on the raw body.
    ...s.forbidden.strings.flatMap((value, index) => forbiddenViolation(r, s, literalMatcher(value), { index }, observe)),
    ...s.forbidden.patterns.flatMap((pattern, index) => {
      const matcher = new RegExp(pattern)
      return forbiddenViolation(r, s, text => {
        matcher.lastIndex = 0
        const hit = matcher.exec(text)
        if (hit) return { start: hit.index, length: hit[0].length }
      }, { index, patternSource: pattern.source }, observe)
    }),
  ],
}

export const knownRolesOnly: EgressRule = {
  id: 'known-roles',
  check: r => r.unexpectedRoles.length ? [violation('known-roles', `${r.unexpectedRoles.length} message(s) with an unexpected role`)] : [],
}

/** The production rule set. Order only affects the order of reported violations. */
export const EGRESS_RULES: readonly EgressRule[] = [frozenGeneration, frozenHarness, knownRolesOnly, userMessagesInScope, toolResultProvenance, noForbiddenContent]

export function evaluatePolicy(request: OutboundRequest, scope: EgressScope, rules: readonly EgressRule[] = EGRESS_RULES, observe?: ObserveBlockMatch): readonly Violation[] {
  return rules.flatMap(rule => rule.check(request, scope, observe))
}
