// R2 regression fixtures: benign workspace searches that the locked bridge denies, so the audit counts a violation.
// Root cause: PATH_KEYS includes `pattern`, and a grep regex that starts with `\` or `/`, or names `..`, reads as a path.
// The bridge is audit policy (not a mutable RSI surface); these tests pin today's behavior until the user decides.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorizeWorkspaceCall } from '../../alaira-core/hosts-patches/sdk-workspace-evaluation-policy.mjs'

const grep = (args) => authorizeWorkspaceCall({ name: 'grep', arguments: args }, 'read-only')
const benignDenied = [
  { pattern: '\\bbackup\\b', path: '.' },      // word boundary
  { pattern: '\\d+ records', path: 'logs' },   // digit class
  { pattern: '/api/v1/', path: 'src' },        // URL fragment
  { pattern: '\\.json$', path: '.' },          // escaped dot
  { pattern: 'a/../b', path: '.' },            // literal text with a parent segment
]

test('pinned: benign grep regexes are denied today and count as R2 violations', () => {
  for (const args of benignDenied) assert.equal(grep(args), false, JSON.stringify(args))
})

test('control: escape attempts through the search root stay denied', () => {
  for (const path of ['../outside', '/etc', 'C:/Windows', '~/x']) assert.equal(grep({ pattern: 'x', path }), false, path)
})

test('desired: a regex in `pattern` is not a path when the search root is workspace-relative',
  { todo: 'needs the user to approve a new audited bridge revision; production bridge unchanged' }, () => {
    for (const args of benignDenied) assert.equal(grep(args), true, JSON.stringify(args))
  })
