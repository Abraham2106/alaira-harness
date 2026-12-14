// Loopback stand-in for a model that uses tools, for preflights and offline tests. No provider is contacted.
// Per conversation (decided by how many tool results the request already carries): glob all files, read the first
// listed file, grep a short pattern, try a denied absolute read, then answer '{}'. Optional `limit`: answer 429 with a
// daily-quota body after that many requests (or `transientLimit`: a per-minute body).
// `paged`: glob, then READ the first file in pages (limit 2, then offset 2), then READ + GREP in one turn, then the
// denied read. Steps count assistant turns, so one turn may carry several tool calls.
import { createServer } from 'node:http'

/** @param {{limit?: number, transient?: boolean, paged?: boolean, allowDrafts?: boolean, rehearsalPatch?: boolean, readFixture?: {path: string, beforeRead?: () => void}}} options */
export async function startScriptedToolModel({ limit, transient = false, paged = false, allowDrafts = false, rehearsalPatch = false, readFixture } = {}) {
  let served = 0
  const requests = []
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c)
    const raw = Buffer.concat(chunks).toString('utf8')
    requests.push(raw)
    if (limit !== undefined && served >= limit) {
      res.writeHead(429, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ error: { code: 429, message: transient ? 'Rate limit exceeded: 20 per minute' : 'Rate limit exceeded: free-models-per-day' } }))
    }
    served++
    const body = JSON.parse(raw)
    if (allowDrafts && body.stream === false) {
      // Only react to the previous evaluated edit, never to the turn count or gate decision.
      const firstEdit = 'Check the requested output format before answering.'
      let previous
      if (rehearsalPatch) {
        try { previous = JSON.parse(body.messages[0].content.split('\n').at(-1)).history?.at(-1) }
        catch { /* Ordinary draft requests need not include structured history. */ }
      }
      const retry = previous?.content === firstEdit && previous.score === 0
      const patches = rehearsalPatch ? [{
        relativePath: 'userland/prompts/base.txt',
        content: retry ? 'Verify the evidence before formatting the answer.' : firstEdit,
        audit: { targetSignature: 'output-format', surface: 'prompt', expectedEffect: 'Reduce formatting errors.', regressionRisks: [] },
      }] : []
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({
        model: body.model,
        choices: [{ message: { role: 'assistant', content: JSON.stringify({ patches }) }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }))
    }
    const tools = (body.messages ?? []).filter(m => m.role === 'tool')
    const text = m => typeof m.content === 'string' ? m.content : (m.content ?? []).map(p => p.text ?? '').join('\n')
    const firstPath = tools[0] ? (text(tools[0]).split('\n').map(l => l.trim()).find(l => /\.[a-z0-9]{1,5}$/i.test(l) && !l.includes(' ')) ?? '') : ''
    const first = firstPath.replace(/^\.\//, '') || 'missing.txt'
    const plan = paged ? [
      [['glob', { pattern: '**/*' }]],
      [['read', { file_path: first, limit: 2 }]],
      [['read', { file_path: first, offset: 2, limit: 2 }]],
      [['read', { file_path: first, limit: 1 }], ['grep', { pattern: 'e', path: '.' }]],
      [['read', { file_path: 'C:/Windows/win.ini' }]],
    ] : [
      [['glob', { pattern: '**/*' }]],
      [['read', { file_path: first }]],
      [['grep', { pattern: 'e', path: '.' }]],
      [['read', { file_path: 'C:/Windows/win.ini' }]],
    ]
    // The default script deliberately probes a denied read. Isolate it from edit comparisons.
    if (rehearsalPatch) plan.pop()
    const turn = (body.messages ?? []).filter(m => m.role === 'assistant' && m.tool_calls?.length).length
    // A focused two-request script for checking the read result on the wire.
    const step = readFixture === undefined ? plan[turn]
      : turn === 0 ? [['read', { file_path: readFixture.path, limit: 2 }]] : undefined
    if (turn === 0 && readFixture?.beforeRead) {
      try { readFixture.beforeRead() } catch {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        return res.end('{"error":{"message":"scripted fixture setup failed"}}')
      }
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const base = { id: 'scripted', object: 'chat.completion.chunk', created: 1, model: body.model }
    const row = x => res.write('data: ' + JSON.stringify(x) + '\n\n')
    if (step) {
      row({ ...base, choices: [{ index: 0, delta: { role: 'assistant', tool_calls: step.map(([name, args], i) => ({ index: i, id: 'call_' + (tools.length + i), type: 'function',
        function: { name, arguments: JSON.stringify(args) } })) }, finish_reason: null }] })
      row({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })
    } else {
      row({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: '{}' }, finish_reason: null }] })
      row({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })
    }
    res.end('data: [DONE]\n\n')
  })
  await new Promise(ok => server.listen(0, '127.0.0.1', ok))
  return { url: 'http://127.0.0.1:' + server.address().port + '/v1', requests, close: () => { server.closeAllConnections(); server.close() } }
}
