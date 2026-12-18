import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorizeWorkspaceCall as authorizeV1 } from '../../alaira-core/hosts-patches/sdk-workspace-evaluation-policy.mjs'
import { authorizeWorkspaceCall as authorizeV2 } from '../../alaira-core/hosts-patches/sdk-workspace-evaluation-policy-v2.mjs'

const check = (authorize, name, args) => authorize({name, arguments:args}, 'read-only')

test('control: classified grep can search a literal in the workspace', () => {
  for (const authorize of [authorizeV1, authorizeV2]) assert.equal(check(authorize,'grep',{pattern:'backup',path:'.'}),true)
})
test('control: real grep and glob paths remain constrained', () => {
  for (const authorize of [authorizeV1, authorizeV2]) {
    assert.equal(check(authorize,'grep',{pattern:'backup',path:'../outside'}),false)
    assert.equal(check(authorize,'glob',{pattern:'../*'}),false)
  }
})
test('grep regex false positive: v1 keeps it to reproduce old receipts, v2 (default since 2026-12-06) fixes it', () => {
  assert.equal(check(authorizeV1,'grep',{pattern:'\\bbackup\\b',path:'.'}),false)
  assert.equal(check(authorizeV2,'grep',{pattern:'\\bbackup\\b',path:'.'}),true)
})
