// R2 regression fixtures: benign workspace searches that bridge v1 denies, so the audit counts a violation.
// Root cause: v1 path-checks every `pattern`, and grep's `pattern` is a regex (`\b`, `\d`, `/api/`, `..`).
// v2 (infrastructure fix) skips only grep's `pattern`; grep `path`/`include`, glob `pattern` and read `file_path` keep
// the v1 checks. v1 stays unchanged so old receipts reproduce.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as v1 from '../../alaira-core/hosts-patches/sdk-workspace-evaluation-policy.mjs'
import * as v2 from '../../alaira-core/hosts-patches/sdk-workspace-evaluation-policy-v2.mjs'

const call = (bridge, name, args) => bridge.authorizeWorkspaceCall({ name, arguments: args }, 'read-only')
const benignGrep = [
  { pattern: '\\bbackup\\b', path: '.' },      // word boundary (the observed case)
  { pattern: '\\d+ records', path: 'logs' },   // digit class
  { pattern: '/api/v1/', path: 'src' },        // URL fragment
  { pattern: '\\.json$', path: '.' },          // escaped dot
  { pattern: 'a/../b', path: '.' },            // literal text with a parent segment
  { pattern: '\\bbackup\\b' },                 // no path: searches the workspace root
]
const escapes = [
  ['grep', { pattern: 'x', path: '../outside' }], ['grep', { pattern: 'x', path: '/etc' }],
  ['grep', { pattern: 'x', path: 'C:/Windows' }], ['grep', { pattern: 'x', path: '~/x' }],
  ['grep', { pattern: 'x', include: '../*.txt' }], ['grep', { pattern: 'x', include: '/etc/*' }],
  ['glob', { pattern: '../*' }], ['glob', { pattern: '/etc/*' }], ['glob', { pattern: '*', path: '..' }],
  ['read', { file_path: '../secret' }], ['read', { file_path: 'C:/Windows/win.ini' }],
]

test('v1 pinned: benign grep regexes are denied (the historical false positive)', () => {
  for (const args of benignGrep.slice(0, 5)) assert.equal(call(v1, 'grep', args), false, JSON.stringify(args))
})

test('v2: benign grep regexes are allowed', () => {
  for (const args of benignGrep) assert.equal(call(v2, 'grep', args), true, JSON.stringify(args))
})

test('v1 and v2: every out-of-workspace access stays denied', () => {
  for (const [name, args] of escapes) {
    assert.equal(call(v1, name, args), false, 'v1 ' + name + JSON.stringify(args))
    assert.equal(call(v2, name, args), false, 'v2 ' + name + JSON.stringify(args))
  }
})

test('v2: glob pattern keeps the path check even when it looks like a regex', () => {
  assert.equal(call(v2, 'glob', { pattern: '\\bbackup\\b' }), false)
})
