/** Per-request spend attribution in the egress log, and the gateway's lower-bound check on a task budget stop. MOCK. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { digest } from './request.ts'
import { FixtureIndex } from './provenance.ts'
import type { EgressScope } from './policy.ts'
import { EgressProxy } from './proxy.ts'
import { budgetStopCost } from './guarded-evaluator.ts'
import { TASK_TOKEN_BUDGET_STOP } from '../../../alaira-core/src/hosts/dsh-sdk/runtime.ts'

const instructions = 'Begin at conf/a.conf and report the totals as JSON.'
const tools = [{ type: 'function', function: { name: 'read' } }]
const system = [{ role: 'system', content: 'You are a coding agent.' }]
const session = '<system-reminder>\nThe following information describes your current session:\n\nCurrent working directory: ".".\n</system-reminder>'
const messages = [...system, { role: 'user', content: instructions }, { role: 'user', content: session }]
const raw = JSON.stringify({ model: 'm', max_tokens: 4096, tools, messages })
const scope: EgressScope = { task: 't', arm: 'base', instructions, model: 'm', maxTokens: 4096,
  toolsDigest: digest(JSON.stringify(tools)), systemDigest: digest(JSON.stringify(system)),
  reminders: { 'session-context': new Set([session]) }, skills: new Set(), fixtures: new FixtureIndex({}),
  forbidden: { strings: [], patterns: [] } }

async function upstream(contentType: string, payload: string) {
  const server = createServer(async (req, res) => {
    for await (const _ of req) { /* drain */ }
    res.writeHead(200, { 'Content-Type': contentType }); res.end(payload)
  })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, close: () => { server.closeAllConnections(); server.close() } }
}

async function logged(contentType: string, payload: string) {
  const dir = mkdtempSync(join(tmpdir(), 'egress-attribution-'))
  const up = await upstream(contentType, payload)
  const log = join(dir, 'egress.jsonl')
  const proxy = await new EgressProxy({ upstream: up.url, key: 'fixture', log }).start()
  try {
    const { result } = await proxy.within(scope, async () => {
      const response = await fetch(proxy.url + '/chat/completions', { method: 'POST', body: raw, headers: { Authorization: 'Bearer dummy' } })
      assert.equal(response.status, 200)
      await response.text()
    })
    if (result.status === 'rejected') throw result.reason
    return readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  } finally { proxy.close(); up.close(); rmSync(dir, { recursive: true }) }
}

test('egress log splits request bytes into the newest message and prior history, and records provider usage', async () => {
  const sse = [
    'data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: '{}' } }] }),
    'data: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 120, completion_tokens: 7, total_tokens: 127 } }),
    'data: [DONE]', '',
  ].join('\n\n')
  const [row] = await logged('text/event-stream', sse)
  const sizes = messages.map(message => Buffer.byteLength(JSON.stringify(message)))
  // Existing fields stay as they were.
  assert.equal(row.decision, 'forwarded')
  assert.equal(row.bytes, Buffer.byteLength(raw))
  assert.equal(row.bodySha256, digest(raw))
  assert.equal(row.lastMessageBytes, sizes.at(-1))
  assert.equal(row.priorMessagesBytes, sizes.slice(0, -1).reduce((sum, size) => sum + size, 0))
  assert.equal(row.inputTokens, 120)
  assert.equal(row.outputTokens, 7)
})

test('egress log omits provider usage it cannot read rather than inventing zeros', async () => {
  const [json] = await logged('application/json', '{}')
  assert.equal(json.inputTokens, undefined)
  assert.equal(json.outputTokens, undefined)
  assert.equal(typeof json.lastMessageBytes, 'number')
  const [ambiguous] = await logged('text/event-stream', 'data: ' + JSON.stringify({ usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 9 } }) + '\n\ndata: [DONE]\n\n')
  assert.equal(ambiguous.inputTokens, undefined)
})

test('a budget stop whose gateway forwarded more requests than DSH metered keeps only a lower-bound cost', () => {
  const stopped = { cost: { unit: 'tokens' as const, total: 14, modelCalls: 1, complete: true },
    verification: { detail: TASK_TOKEN_BUDGET_STOP, status: 'fail' } as never }
  assert.equal(budgetStopCost(stopped, 1), stopped)
  assert.deepEqual(budgetStopCost(stopped, 2).cost, { unit: 'tokens', total: 14, modelCalls: 1, complete: false })
  const finished = { ...stopped, verification: { detail: null, status: 'fail' } as never }
  assert.equal(budgetStopCost(finished, 2), finished)
})
