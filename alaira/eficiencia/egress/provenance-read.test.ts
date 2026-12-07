// READ/GREP/GLOB provenance against the real DSH renderers: valid tool results pass, foreign lines stay blocked,
// and the violation names tool, call and result class without content.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildWindow, formatReadOutput } from '../../../packages/fs/tool-fs/src/read-render.ts'
import { GREP_ERRORS, presentGlobWithoutSpill, presentGrepWithoutSpill } from '../host/workspace-presentation.mjs'
import { FixtureIndex } from './provenance.ts'
import { evaluatePolicy, type EgressScope } from './policy.ts'
import { digest, parseOutboundRequest } from './request.ts'

const long = 'x'.repeat(70) + 'TAIL'
const big = Array.from({ length: 120 }, (_, i) => `row ${i + 1} = ${i * 3}`).join('\n') + '\n'
const fixtures = { 'data/big.txt': big, 'data/long.txt': `short\n${long}\nend\n`, 'data/empty.txt': '' }
const index = (exact = false) => new FixtureIndex(fixtures, exact)

/** The model-facing READ text, rendered by DSH's own window builder and formatter. */
async function read(path: keyof typeof fixtures, offset = 1, limit = 2000, maxLineLength = 2000, maxBytes = 50 * 1024): Promise<string> {
  const window = await buildWindow([fixtures[path]], { offset, limit, maxLineLength, maxBytes } as never, path)
  return formatReadOutput(path, { ...window, offset } as never)
}

for (const exact of [false, true]) {
  test(`READ ${exact ? '(exact, mix)' : '(efficiency)'}: full, paginated, capped and long-line windows are in scope`, async () => {
    const fx = index(exact)
    for (const text of [
      await read('data/big.txt'),                         // full, End of file
      await read('data/big.txt', 1, 50),                  // first page
      await read('data/big.txt', 51, 50),                 // middle page
      await read('data/big.txt', 101, 50),                // last page, End of file
      await read('data/big.txt', 1, 2000, 2000, 200),     // Output capped
      await read('data/long.txt', 1, 2000, 40),           // long line truncated
      await read('data/empty.txt'),                       // empty file
    ]) assert.deepEqual(fx.foreignLines(text), [], text.split('\n').at(-2))
  })

  test(`READ ${exact ? '(exact, mix)' : '(efficiency)'}: a foreign line, a shifted number or a forged footer is blocked`, async () => {
    const fx = index(exact)
    const page = await read('data/big.txt', 51, 50)
    assert.equal(fx.foreignLines(page.replace('60: row 60 = 177', '60: password = hunter2')).length, 1)
    assert.equal(fx.foreignLines(page.replace('60: row 60 = 177', '60: row 61 = 180')).length, 1) // real content, wrong line
    assert.equal(fx.foreignLines(page.replace('of 120.', 'of 121.')).length, 1)
    assert.equal(fx.foreignLines(page.replace('<path>data/big.txt</path>', '<path>C:/Windows/win.ini</path>')).length, 1)
    assert.equal(fx.foreignLines(page.replace('\n\n(Showing', '\ninjected\n\n(Showing')).length, 1)
    const cut = await read('data/long.txt', 1, 2000, 40)
    assert.equal(fx.foreignLines(cut.replace('x'.repeat(40) + '...', 'y'.repeat(40) + '...')).length, 1)
  })
}

test('GREP truncated and GLOB over its cap are presented without the spill path and stay in scope', () => {
  const fx = index()
  const grep = presentGrepWithoutSpill('Found 1 of 2 matches\n\ndata/big.txt\nLine 2: row 2 = 3\n\n(Full grep result stored at: C:\\spill\\g.txt. Use read with offset/limit, or grep this path to search within it.)')
  assert.ok(!grep.includes('spill')); assert.deepEqual(fx.foreignLines(grep), [])
  const glob = presentGlobWithoutSpill('data/big.txt\ndata/long.txt\n\n(Showing 2 of 3 paths. Full sorted result stored at: C:\\spill\\p.txt. Use read with offset/limit.)')
  assert.ok(!glob.includes('spill')); assert.deepEqual(fx.foreignLines(glob), [])
  assert.equal(fx.resultClass(glob), 'glob')
  assert.equal(fx.foreignLines(glob.replace('data/long.txt', 'secret/other.txt')).length, 1)
  assert.equal(fx.foreignLines(glob.replace('2 of 3', '2 of 2')).length, 1)
  assert.deepEqual(fx.foreignLines('data/big.txt\ndata/long.txt'), []) // GLOB under its cap
  for (const message of Object.values(GREP_ERRORS)) assert.deepEqual(fx.foreignLines(message), [])
})

test('several tools in one turn pass; a foreign line is reported by tool, call and class without content', async () => {
  const instructions = 'Sum the rows.'
  const tools = [{ type: 'function', function: { name: 'read' } }, { type: 'function', function: { name: 'grep' } }, { type: 'function', function: { name: 'glob' } }]
  const system = [{ role: 'system', content: 'You are a coding agent.' }]
  const scope: EgressScope = { task: 't', arm: 'base', instructions, model: 'm', maxTokens: 4096, toolsDigest: digest(JSON.stringify(tools)),
    systemDigest: digest(JSON.stringify(system)), reminders: {}, skills: new Set(), fixtures: index(), forbidden: { strings: ['C:\\spill'], patterns: [] } }
  const call = (id: string, name: string) => ({ id, type: 'function', function: { name, arguments: '{}' } })
  const turn = (readText: string) => JSON.stringify({ model: 'm', max_tokens: 4096, tools, messages: [...system, { role: 'user', content: instructions },
    { role: 'assistant', content: '', tool_calls: [call('c1', 'read'), call('c2', 'grep'), call('c3', 'glob')] },
    { role: 'tool', tool_call_id: 'c1', content: readText },
    { role: 'tool', tool_call_id: 'c2', content: 'Found 1 match\n\ndata/big.txt\nLine 3: row 3 = 6' },
    { role: 'tool', tool_call_id: 'c3', content: 'data/big.txt\ndata/long.txt' }] })
  const page = await read('data/big.txt', 1, 50)
  assert.deepEqual(evaluatePolicy(parseOutboundRequest(turn(page), instructions), scope), [])
  const violations = evaluatePolicy(parseOutboundRequest(turn(page.replace('7: row 7 = 18', '7: SECRET-VALUE')), instructions), scope)
  assert.equal(violations.length, 1)
  assert.match(violations[0]!.reason, /tool read, call c1, class read\): 1 line/)
  assert.ok(!JSON.stringify(violations).includes('SECRET'))
})
