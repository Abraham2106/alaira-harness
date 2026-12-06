// Host overlay for evaluation sessions, identical in both arms (infrastructure, not an RSI candidate).
// The model only works with workspace-relative paths (the locked bridge denies absolute ones), so the absolute
// location of the evaluation workspace on this machine is never shown to it: not in the session context
// (working directory, file policy) and not in tool results (e.g. the read tool's <path> label).
// Registered with `prepend` so it wraps every other handler and rewrites their final output.
export const name = 'alaira-workspace-presentation'

const ABSOLUTE_WORKSPACE = /(?:[A-Za-z]:|\/)(?:[^\s"'<>]*?)[\\/]+workspace(?=[\\/"'<>\s]|$)([\\/]+)?/g

/** Replace absolute paths of the evaluation workspace by workspace-relative ones ("." for the root itself). */
export function relativizeWorkspace(text) {
  return text.replace(ABSOLUTE_WORKSPACE, (_match, separator) => (separator ? '' : '.'))
}

// The SDK embeds some workspace fields as JSON string literals in a plain-text reminder.
export function relativeSessionContext(text) {
  return text.split('\n').map(line => {
    if (!/^(?:Current working directory:|Current DSH file policy:)/.test(line)) return line
    return relativizeWorkspace(line.replace(/"(?:\\.|[^"\\])*"/g, quoted => {
      try {
        const path = JSON.parse(quoted)
        const relative = relativizeWorkspace(path)
        return path === relative ? quoted : JSON.stringify(relative)
      } catch { return quoted }
    }))
  }).join('\n')
}

// A spill is host-private and outside the locked bridge. Give actionable guidance without its path.
export const GREP_TRUNCATED = '(More matches omitted; narrow pattern, path, or include to see more.)'
export function presentGrepWithoutSpill(text) {
  if (!/^Found \d+ of \d+ matches\r?\n/.test(text)) return text
  return text.replace(/\r?\n\r?\n\(Full grep result stored at: [^\r\n]+\. Use read with offset\/limit, or grep this path to search within it\.\)\s*$/,
    '\n\n' + GREP_TRUNCATED)
}
const rewriteBlocks = (content, toolName) => Array.isArray(content)
  ? content.map(block => (block?.type === 'text' && typeof block.text === 'string' ? { ...block, text: relativizeWorkspace(toolName === 'grep' ? presentGrepWithoutSpill(block.text) : block.text) } : block))
  : content

/**
 * Model-facing presentation of one tool result with workspace paths made relative. A decision usually carries no
 * content: the tool's own renderer produces it later. In that case render it here, the same way, and override it.
 * Returns the decision unchanged when nothing would change, so presentation stays byte-identical otherwise.
 */
export function relativePresentation(exec, result, decision) {
  if (!decision || decision.kind !== 'accept' || Object.hasOwn(decision, 'value')) return decision
  if (Array.isArray(decision.content)) {
    const content = rewriteBlocks(decision.content, exec?.name)
    return JSON.stringify(content) === JSON.stringify(decision.content) ? decision : { ...decision, content }
  }
  const render = exec?.definition?.output?.render
  if (typeof render !== 'function' || result?.isError) return decision
  const rendered = render(exec.arguments, result.value)
  if (!Array.isArray(rendered)) return decision
  const content = rewriteBlocks(rendered, exec?.name)
  return JSON.stringify(content) === JSON.stringify(rendered) ? decision : { ...decision, content }
}

export function apply(ctx) {
  ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
    const assembly = await next()
    for (const entry of assembly.contexts ?? []) if (typeof entry.text === 'string') entry.text = relativeSessionContext(entry.text)
    return assembly
  }, { prepend: true })
  ctx.on('tools/post-execute', async (exec, result, next) => relativePresentation(exec, result, await next()), { prepend: true })
}
