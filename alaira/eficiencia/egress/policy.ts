/**
 * Egress policy: a request may leave the machine only if every rule passes for the task and arm in flight.
 * Rules are independent strategies over the typed request; adding one does not touch the others. Violations are
 * content-free (rule id plus a short structural reason) so they can be logged without leaking what was blocked.
 */
import type { OutboundRequest, UserMessageKind } from './request.ts'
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
  /** The caller may reserve a conservative upper bound before each dispatch. */
  readonly reserveGeneration?: (request: OutboundRequest) => boolean
  readonly projectRequest?: (raw: string) => string
  readonly meterGeneration?: (request: OutboundRequest) => ((total?: number, status?: number) => void) | null
  readonly fixtures: FixtureIndex
  readonly forbidden: ForbiddenContent
}

export interface Violation { readonly rule: string, readonly reason: string }

export interface EgressRule {
  readonly id: string
  check(request: OutboundRequest, scope: EgressScope): readonly Violation[]
}

/** Detect literals nested in a JSON-quoted reminder as well as plain decoded messages. */
export function containsForbiddenLiteral(request: OutboundRequest, value: string): boolean {
  const quoted = JSON.stringify(value).slice(1, -1)
  return [request.raw, ...request.decoded].some(text => text.includes(value) || text.includes(quoted))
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
  check: (r, s) => r.toolResults.flatMap((result, index) => {
    const foreign = s.fixtures.foreignLines(result).length
    const call = r.toolResultCalls?.[index]
    return foreign ? [violation('tool-provenance', `tool result ${index} (tool ${call?.tool ?? 'unknown'}, call ${call?.callId ?? '?'}, class ${s.fixtures.resultClass(result)}): ${foreign} line(s) not derived from the task's fixtures`)] : []
  }),
}

export const noForbiddenContent: EgressRule = {
  id: 'forbidden-content',
  check: (r, s) => [
    // Checked on decoded values (no JSON escaping can hide a match) and on the raw body.
    ...s.forbidden.strings.flatMap((value, i) => containsForbiddenLiteral(r, value)
      ? [violation('forbidden-content', `forbidden string #${i}`)] : []),
    ...s.forbidden.patterns.flatMap((pattern, i) => pattern.test(r.raw) || r.decoded.some(text => pattern.test(text))
      ? [violation('forbidden-content', `forbidden pattern #${i}`)] : []),
  ],
}

export const knownRolesOnly: EgressRule = {
  id: 'known-roles',
  check: r => r.unexpectedRoles.length ? [violation('known-roles', `${r.unexpectedRoles.length} message(s) with an unexpected role`)] : [],
}

/** The production rule set. Order only affects the order of reported violations. */
export const EGRESS_RULES: readonly EgressRule[] = [frozenGeneration, frozenHarness, knownRolesOnly, userMessagesInScope, toolResultProvenance, noForbiddenContent]

export function evaluatePolicy(request: OutboundRequest, scope: EgressScope, rules: readonly EgressRule[] = EGRESS_RULES): readonly Violation[] {
  return rules.flatMap(rule => rule.check(request, scope))
}
