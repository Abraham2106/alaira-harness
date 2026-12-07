import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseRoundSpec, selectRoundTasks} from './plan.ts'

const spec = { id:'diagnostic', partition:'heldIn', change:{contextBoundary:true} }

test('a minimal system prompt is a single round change when the base declares tools', () => {
  const change = { systemPrompt: 'minimal' }
  const baseComponents = { tools: ['read', 'glob'] }
  const round = parseRoundSpec({ ...spec, baseComponents, change })
  assert.deepEqual(round.change, change)
  assert.deepEqual(round.baseComponents, { tools: ['glob', 'read'] })
  assert.throws(() => parseRoundSpec({ ...spec, change }), /requires an explicit tools component/)
  assert.throws(() => parseRoundSpec({ ...spec, baseComponents: change, change: { tools: ['read'] } }),
    /requires an explicit tools component/)
})

test('diagnostic subsets preserve partition order and cannot add reserved work', () => {
  const tasks = ['a','b','c']
  assert.deepEqual(selectRoundTasks(parseRoundSpec(spec), tasks), tasks)
  assert.deepEqual(selectRoundTasks(parseRoundSpec({...spec, diagnosticTasks:['c','b']}), tasks), ['b','c'])
  for (const diagnosticTasks of [[],['a','a'],['a','b','c'],['b','reserved']]) {
    assert.throws(() => selectRoundTasks(parseRoundSpec({...spec,diagnosticTasks}),tasks))
  }
  assert.throws(() => parseRoundSpec({...spec, partition:'heldOut', developmentRounds:['r1','r2'], diagnosticTasks:['a']}))
})
