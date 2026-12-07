// Mix projection: does a candidate's declared surface reach the bytes the provider would receive?
// Same scripted trajectory for both arms (first request and a later one with parallel tool calls and results).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BASELINE_MODEL, projectBaseline, READONLY_PROMPT, type ArmSurface } from './baseline-wire.ts'

const task = 'Sum the amounts in the workspace and answer as JSON.'
const MARKER = 'ZX-CANDIDATE-MARKER-7f3a'
const sdk = (system: string, later: boolean) => JSON.stringify({ model: BASELINE_MODEL, max_tokens: 4096,
  tools: ['glob', 'grep', 'read'].map(name => ({ type: 'function', function: { name, description: 'sdk description' } })),
  messages: [{ role: 'system', content: system }, { role: 'user', content: task },
    ...(later ? [
      { role: 'assistant', content: null, tool_calls: [
        { id: 'call_0', type: 'function', function: { name: 'read', arguments: '{"file_path":"a.txt","limit":2}' } },
        { id: 'call_1', type: 'function', function: { name: 'grep', arguments: '{"pattern":"e"}' } }] },
      { role: 'tool', tool_call_id: 'call_0', content: 'one' },
      { role: 'tool', tool_call_id: 'call_1', content: 'two' },
    ] : [])] })

test('without a declared surface, a candidate prompt in the SDK request never reaches the provider', () => {
  for (const later of [false, true]) {
    const base = projectBaseline(sdk('base prompt', later), task, 4096)
    const candidate = projectBaseline(sdk('base prompt\n' + MARKER, later), task, 4096)
    assert.equal(candidate.includes(MARKER), false)
    assert.equal(candidate, base) // different profiles on disk, identical treatment on the wire
  }
})

const surfaces: Record<string, { surface: ArmSurface, differs: (b: any, c: any) => void }> = {
  prompt: { surface: { system: READONLY_PROMPT + '\n\n' + MARKER },
    differs: (b, c) => { b.messages[0].content = c.messages[0].content } },
  schema: { surface: { toolDescriptions: { read: 'Read a file. ' + MARKER } },
    differs: (b, c) => { b.tools = c.tools } },
}

for (const [name, { surface, differs }] of Object.entries(surfaces)) {
  test(`a declared ${name} surface reaches the first and later requests and is the only difference`, () => {
    for (const later of [false, true]) {
      const base = JSON.parse(projectBaseline(sdk('whatever the SDK rendered', later), task, 4096))
      const candidate = JSON.parse(projectBaseline(sdk('whatever the SDK rendered', later), task, 4096, surface))
      assert.ok(JSON.stringify(candidate).includes(MARKER), `marker missing (later=${later})`)
      assert.equal(JSON.stringify(base).includes(MARKER), false)
      assert.notDeepEqual(base, candidate)
      differs(base, candidate)
      assert.deepEqual(base, candidate, 'arms differ outside the declared surface')
    }
  })
}

test('an empty or unknown surface is refused instead of silently falling back to the base', () => {
  assert.throws(() => projectBaseline(sdk('x', false), task, 4096, { system: '  ' }))
  assert.throws(() => projectBaseline(sdk('x', false), task, 4096, { toolDescriptions: { bash: 'run' } as never }))
})
