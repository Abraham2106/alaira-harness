import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseRoundSpec, selectRoundTasks} from './plan.ts'

const spec = { id:'diagnostic', partition:'heldIn', change:{contextBoundary:true} }

test('diagnostic subsets preserve partition order and cannot add reserved work', () => {
  const tasks = ['a','b','c']
  assert.deepEqual(selectRoundTasks(parseRoundSpec(spec), tasks), tasks)
  assert.deepEqual(selectRoundTasks(parseRoundSpec({...spec, diagnosticTasks:['c','b']}), tasks), ['b','c'])
  for (const diagnosticTasks of [[],['a','a'],['a','b','c'],['b','reserved']]) {
    assert.throws(() => selectRoundTasks(parseRoundSpec({...spec,diagnosticTasks}),tasks))
  }
  assert.throws(() => parseRoundSpec({...spec, partition:'heldOut', developmentRounds:['r1','r2'], diagnosticTasks:['a']}))
})
