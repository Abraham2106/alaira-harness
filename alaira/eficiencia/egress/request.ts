/**
 * Typed view of one outbound chat-completions request. The egress policy reasons about message kinds and structure,
 * never about raw string equality of whole bodies.
 */
import { createHash } from 'node:crypto'
import { relativeSessionContext } from '../host/workspace-presentation.mjs'

export const digest = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex')

/** What a user-role message is, as far as the harness is concerned. */
export type UserMessageKind = 'instructions' | 'session-context' | 'inherited-instructions' | 'skill-catalog' | 'unknown'

export interface UserMessage {
  readonly kind: UserMessageKind
  readonly text: string
  /** Skill identifiers, only for `skill-catalog`. */
  readonly skills?: readonly string[]
}

export interface MessageLocation {
  readonly role: 'system' | 'user' | 'assistant' | 'tool' | 'unknown'
  readonly kind: string
  readonly index: number
}

export interface OutboundRequest {
  readonly raw: string
  readonly staticOptionsDigest: string
  readonly model: unknown
  readonly maxTokens: unknown
  readonly toolsDigest: string
  readonly toolNames: readonly string[]
  readonly toolSchemas: readonly { readonly name: string, readonly digest: string }[]
  readonly systemDigest: string
  readonly systemBytes: number
  readonly user: readonly UserMessage[]
  readonly toolResults: readonly string[]
  /** Per tool result, parallel to `toolResults`: the call id and the tool name the assistant used (no content). */
  readonly toolResultCalls: readonly { readonly callId: string, readonly tool: string }[]
  readonly toolResultMessageIndexes: readonly number[]
  readonly assistant: readonly string[]
  readonly unexpectedRoles: readonly string[]
  /** Every string the provider would read, JSON-decoded (message texts, tool-call arguments, all nested values). */
  readonly decoded: readonly string[]
}

export class MalformedRequestError extends Error {}

export const messageText = (content: unknown): string =>
  typeof content === 'string' ? content
    : Array.isArray(content) ? content.map(part => typeof part === 'string' ? part : (part as { text?: string })?.text ?? '').join('\n')
      : ''

/** Collect every string value, decoding JSON-encoded strings (tool-call arguments) one level. */
function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 32) return
  if (typeof value === 'string') {
    out.push(value)
    if (depth < 30 && /^\s*[[{]/.test(value)) { try { collectStrings(JSON.parse(value), out, depth + 1) } catch { /* plain text */ } }
  } else if (Array.isArray(value)) for (const item of value) collectStrings(item, out, depth + 1)
  else if (value !== null && typeof value === 'object') for (const item of Object.values(value)) collectStrings(item, out, depth + 1)
}

const SKILL_ENTRY = /^- `([a-z0-9][a-z0-9-]*)`: /gm

/** Classify a user message given the instructions of the task in flight. */
export function classifyUserMessage(text: string, instructions: string): UserMessage {
  if (text === instructions) return { kind: 'instructions', text }
  if (/^<system-reminder>\s*The following workspace instructions may be relevant/.test(text)) return { kind: 'inherited-instructions', text }
  // First publication, or DSH's complete replacement catalog. Either way only a captured catalog text is authorized.
  if (/^<system-reminder>\s*(?:A skill is a reusable set of task-specific instructions|The available skill catalog changed\.)/.test(text)
    && text.includes('<available_skills>')) {
    return { kind: 'skill-catalog', text, skills: [...text.matchAll(SKILL_ENTRY)].map(match => match[1]!) }
  }
  if (/^<system-reminder>\s*The following information describes your current session/.test(text)) return { kind: 'session-context', text }
  return { kind: 'unknown', text }
}

/** Decoded strings with their original message positions, for local block diagnostics. */
export function* messageStrings(raw: string, instructions: string): Iterable<{ text: string, location: MessageLocation }> {
  const { messages } = JSON.parse(raw)
  for (const [index, message] of messages.entries()) {
    const strings: string[] = []
    collectStrings(message, strings, 2)
    const role = message?.role
    const knownRole = role === 'system' || role === 'user' || role === 'assistant' || role === 'tool' ? role : 'unknown'
    const kind = knownRole === 'user' ? classifyUserMessage(messageText(message.content), instructions).kind : knownRole
    for (const text of strings) yield { text, location: { role: knownRole, kind, index } }
    // A match can occur only in the serialized JSON, for example in a property name.
    yield { text: JSON.stringify(message), location: { role: knownRole, kind, index } }
  }
}

/** Final presentation seam: DSH may serialize a retained session reminder after the host's assembly hook. */
export function normalizeOutboundSession(raw: string, instructions: string): string {
  const body = JSON.parse(raw)
  if (body === null || typeof body !== 'object' || !Array.isArray(body.messages)) return raw
  let changed = false
  const normalize = (text: string): string => {
    const next = relativeSessionContext(text)
    changed ||= next !== text
    return next
  }
  for (const message of body.messages) {
    if (message?.role !== 'user' || classifyUserMessage(messageText(message.content), instructions).kind !== 'session-context') continue
    if (typeof message.content === 'string') message.content = normalize(message.content)
    else if (Array.isArray(message.content)) message.content = message.content.map((part: unknown) =>
      part !== null && typeof part === 'object' && 'type' in part && part.type === 'text' && 'text' in part && typeof part.text === 'string'
        ? { ...part, text: normalize(part.text) }
        : part)
  }
  return changed ? JSON.stringify(body) : raw
}

export function parseOutboundRequest(raw: string, instructions: string): OutboundRequest {
  let body: any
  try { body = JSON.parse(raw) } catch { throw new MalformedRequestError('request body is not JSON') }
  if (body === null || typeof body !== 'object' || !Array.isArray(body.messages)) throw new MalformedRequestError('request has no messages')
  const tools = Array.isArray(body.tools) ? body.tools : []
  const system = body.messages.filter((m: { role?: string }) => m?.role === 'system')
  const systemJson = JSON.stringify(system)
  const user: UserMessage[] = [], toolResults: string[] = [], assistant: string[] = [], unexpectedRoles: string[] = []
  const toolResultMessageIndexes: number[] = []
  const toolResultCalls: { callId: string, tool: string }[] = [], callNames = new Map<string, string>()
  for (const [index, message] of body.messages.entries()) {
    if (message?.role === 'assistant' && Array.isArray(message.tool_calls)) {
      for (const call of message.tool_calls) callNames.set(String(call?.id), String(call?.function?.name ?? call?.name ?? 'unknown'))
    }
    switch (message?.role) {
      case 'system': break
      case 'user': user.push(classifyUserMessage(messageText(message.content), instructions)); break
      case 'tool': {
        toolResults.push(messageText(message.content))
        toolResultMessageIndexes.push(index)
        const callId = String(message.tool_call_id ?? '')
        toolResultCalls.push({ callId, tool: callNames.get(callId) ?? 'unknown' })
        break
      }
      case 'assistant': assistant.push(messageText(message.content) + JSON.stringify(message.tool_calls ?? [])); break
      default: unexpectedRoles.push(String(message?.role))
    }
  }
  const decoded: string[] = []
  collectStrings(body, decoded)
  return {
    staticOptionsDigest: digest(JSON.stringify(Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'messages')))),
    decoded, raw, model: body.model, maxTokens: body.max_tokens ?? body.max_completion_tokens ?? null,
    toolsDigest: digest(JSON.stringify(tools)), toolNames: tools.map((t: any) => String(t?.function?.name ?? t?.name)).sort(),
    toolSchemas: tools.map((t: any) => ({ name: String(t?.function?.name ?? t?.name), digest: digest(JSON.stringify(t)) })),
    systemDigest: digest(systemJson), systemBytes: Buffer.byteLength(systemJson), user, toolResults, toolResultCalls,
    toolResultMessageIndexes, assistant, unexpectedRoles,
  }
}
