import { classifyUserMessage } from '../eficiencia/egress/request.ts'
export const BASELINE_MODEL = 'stealth/tinsel-alpha'
export const READONLY_PROMPT = 'Solve the approved synthetic task using read, glob, and grep on its workspace fixtures. Use relative paths. Return the answer in the requested format.'
const str = { type: 'string' }
const specs = {
  read: { properties: { file_path: str, offset: { type: 'integer' }, limit: { type: 'integer' } }, required: ['file_path'] },
  glob: { properties: { pattern: str, path: str }, required: ['pattern'] },
  grep: { properties: { pattern: str, path: str, include: str }, required: ['pattern'] },
}
type ToolName = keyof typeof specs
/**
 * The arm's declared surface. The projection rebuilds the system message and tool schemas locally, so a candidate
 * that changes the prompt or a tool description must be passed here: the SDK request's own system message and
 * schemas are discarded and would never reach the model.
 */
export interface ArmSurface {
  readonly system?: string
  readonly toolDescriptions?: Partial<Record<ToolName, string>>
}
const schemasFor = (surface: ArmSurface) => Object.entries(specs).map(([name, schema]) => ({ type: 'function', function: {
  name, description: surface.toolDescriptions?.[name as ToolName] ?? 'Read-only synthetic workspace operation: ' + name,
  parameters: { type: 'object', additionalProperties: false, ...schema },
} }))
const allowed = new Set(Object.keys(specs))
function checkSurface(surface: ArmSurface): void {
  if (surface.system !== undefined && (typeof surface.system !== 'string' || surface.system.trim() === '')) throw new Error('empty system surface')
  for (const [name, text] of Object.entries(surface.toolDescriptions ?? {})) {
    if (!allowed.has(name) || typeof text !== 'string' || text.trim() === '') throw new Error('invalid tool description surface')
  }
}
const okId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v)
function plain(content: any): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content) && content.every(p => p && p.type === 'text' && typeof p.text === 'string')) return content.map(p => p.text).join('\n')
  throw new Error('unsupported content block')
}

/** Build outgoing bytes from a closed projection, not from the original SDK request fields. */
export function projectBaseline(raw: string, instructions: string, maxOutput: number | null, surface: ArmSurface = {}): string {
  checkSurface(surface)
  const body = JSON.parse(raw)
  if (body.model !== BASELINE_MODEL || (maxOutput !== null && (body.max_tokens ?? body.max_completion_tokens) !== maxOutput) ||
      !Array.isArray(body.messages) || !Array.isArray(body.tools)) throw new Error('baseline request envelope mismatch')
  // Refuse an unexpected runtime tool, even though the schemas sent below are constructed locally.
  const names = body.tools.map((entry: any) => entry?.function?.name).sort().join(',')
  if (names !== 'glob,grep,read') throw new Error('baseline runtime tool set mismatch')
  const messages: object[] = [{ role: 'system', content: surface.system ?? READONLY_PROMPT }]
  let taskCount = 0
  const calls = new Set<string>()
  for (const m of body.messages) {
    switch (m?.role) {
      case 'system': break // Replaced with the single literal authorized above.
      case 'user': {
        const text = plain(m.content)
        const { kind } = classifyUserMessage(text, instructions)
        if (kind === 'instructions') { taskCount++; messages.push({ role: 'user', content: instructions }) }
        else if (kind === 'unknown') throw new Error('unknown user message')
        // Discard local runtime context, instructions and skills, never forward their contents.
        break
      }
      case 'assistant': {
        const content = m.content === null || m.content === undefined ? null : plain(m.content)
        const projected = (m.tool_calls ?? []).map((call: any) => {
          if (!okId(call?.id) || calls.has(call.id) || call.type !== 'function' || !allowed.has(call.function?.name) ||
              typeof call.function.arguments !== 'string') throw new Error('unexpected tool call')
          calls.add(call.id)
          return { id: call.id, type: 'function', function: { name: call.function.name, arguments: call.function.arguments } }
        })
        const extra = typeof m.reasoning === 'string' ? { reasoning: m.reasoning } : {}
        messages.push({ role: 'assistant', content, ...(projected.length ? { tool_calls: projected } : {}), ...extra })
        break
      }
      case 'tool':
        if (!okId(m.tool_call_id) || !calls.delete(m.tool_call_id)) throw new Error('unbound tool result')
        messages.push({ role: 'tool', tool_call_id: m.tool_call_id, content: plain(m.content) })
        break
      default: throw new Error('unexpected message role')
    }
  }
  if (taskCount !== 1 || calls.size) throw new Error('missing approved task or tool result')
  return JSON.stringify({ model: BASELINE_MODEL, messages, tools: schemasFor(surface),...(maxOutput===null?{}:{max_tokens:maxOutput}), stream: true,
    stream_options: { include_usage: true } })
}
