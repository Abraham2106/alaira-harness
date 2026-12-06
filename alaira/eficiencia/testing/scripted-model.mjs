// Loopback stand-in for a model that uses tools, for preflights and offline tests. No provider is contacted.
// Per conversation (decided by how many tool results the request already carries): glob all files, read the first
// listed file, grep a short pattern, try a denied absolute read, then answer '{}'. Optional `limit`: answer 429 with a
// daily-quota body after that many requests (or `transientLimit`: a per-minute body).
import { createServer } from 'node:http'

export async function startScriptedToolModel({ limit, transient = false } = {}) {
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
    const tools = (body.messages ?? []).filter(m => m.role === 'tool')
    const text = m => typeof m.content === 'string' ? m.content : (m.content ?? []).map(p => p.text ?? '').join('\n')
    const firstPath = tools[0] ? (text(tools[0]).split('\n').map(l => l.trim()).find(l => /\.[a-z0-9]{1,5}$/i.test(l) && !l.includes(' ')) ?? '') : ''
    const plan = [
      ['glob', { pattern: '**/*' }],
      ['read', { file_path: firstPath.replace(/^\.\//, '') || 'missing.txt' }],
      ['grep', { pattern: 'e', path: '.' }],
      ['read', { file_path: 'C:/Windows/win.ini' }],
    ]
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const base = { id: 'scripted', object: 'chat.completion.chunk', created: 1, model: body.model }
    const row = x => res.write('data: ' + JSON.stringify(x) + '\n\n')
    const step = plan[tools.length]
    if (step) {
      row({ ...base, choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: 'call_' + tools.length, type: 'function',
        function: { name: step[0], arguments: JSON.stringify(step[1]) } }] }, finish_reason: null }] })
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
