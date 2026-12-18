const MAX_LINE = 128 * 1024

/** Extract numeric usage from completed SSE only. Never returns provider messages or reasoning. */
export function generationUsage() {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let pending = '', usage, split, done = false, ambiguous = false
  function line(s) {
    if (!s.startsWith('data:')) return
    const data = s.slice(5).trim()
    if (data === '[DONE]') { if (done) ambiguous = true; done = true; return }
    if (done) { ambiguous = true; return }
    try {
      const frame = JSON.parse(data)
      if (frame.error) ambiguous = true
      if (frame.usage == null) return
      const { prompt_tokens: input, completion_tokens: output, total_tokens: total } = frame.usage
      if (![input, output, total].every(n => Number.isSafeInteger(n) && n >= 0) || input + output !== total ||
          (usage !== undefined && usage !== total)) ambiguous = true
      else { usage = total; split = { inputTokens: input, outputTokens: output } }
    } catch { ambiguous = true }
  }
  return {
    push(chunk) {
      if (ambiguous) return
      try { pending += decoder.decode(chunk, { stream: true }) } catch { ambiguous = true; return }
      const lines = pending.split('\n'); pending = lines.pop() ?? ''
      if (pending.length > MAX_LINE || lines.some(l => l.length > MAX_LINE)) { ambiguous = true; return }
      lines.forEach(line)
    },
    finish() {
      try { pending += decoder.decode() } catch { ambiguous = true }
      if (pending) line(pending)
      return done && !ambiguous ? usage : undefined
    },
    /** Provider input and output tokens of the settled total; call after finish(). */
    tokens() { return done && !ambiguous ? split : undefined },
  }
}
