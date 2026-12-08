import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorizeWorkspaceCall } from '../../alaira-core/hosts-patches/sdk-workspace-evaluation-policy.mjs'

const check = (name, args) => authorizeWorkspaceCall({name, arguments:args}, 'read-only')

test('control: classified grep can search a literal in the workspace', () => {
  assert.equal(check('grep',{pattern:'backup',path:'.'}),true)
})
test('control: real grep and glob paths remain constrained', () => {
  assert.equal(check('grep',{pattern:'backup',path:'../outside'}),false)
  assert.equal(check('glob',{pattern:'../*'}),false)
})
test('known false positive: distinguishing grep regex from a path needs a new audited host baseline',
  {todo:'The production bridge is deliberately unchanged for this comparative run.'}, () => {
    assert.equal(check('grep',{pattern:'\\bbackup\\b',path:'.'}),true)
  })
