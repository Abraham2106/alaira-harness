// Loopback OpenAI-compatible mock for plumbing rehearsals: answers every request with '{}' and logs request sizes.
// Usage: node alaira/xray-mock-provider.mjs <port> <log.jsonl>. No provider is contacted.
import { createServer } from 'node:http'
import { appendFileSync } from 'node:fs'
const [port, log, limit] = process.argv.slice(2)
let served = 0  // optional third arg: answer 429 (daily-limit body) after this many requests
createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c)
  const body = Buffer.concat(chunks).toString('utf8')
  let p = {}; try { p = JSON.parse(body) } catch {}
  appendFileSync(log, JSON.stringify({ at: Date.now(), bytes: Buffer.byteLength(body), tools: (p.tools ?? []).length,
    ambient: /Repository agent instructions|available_skills/i.test(body) }) + '\n')
  if (limit !== undefined && served >= Number(limit)) {
    res.writeHead(429, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({ error: { code: 429, message: 'Rate limit exceeded: free-models-per-day (mock)' } }))
  }
  served++
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const base = { id: 'mock', object: 'chat.completion.chunk', created: 1, model: 'mock' }
  res.write('data: ' + JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: '{}' }, finish_reason: null }] }) + '\n\n')
  res.write('data: ' + JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }) + '\n\n')
  res.end('data: [DONE]\n\n')
}).listen(Number(port), '127.0.0.1')
