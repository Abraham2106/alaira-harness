import assert from 'node:assert/strict'
import { test } from 'node:test'
import { relativeSessionContext, relativizeWorkspace } from './workspace-presentation.mjs'

const win = 'C:\\ah\\wt\\mono\\.runtime\\efficiency\\r\\work\\eval-a\\workspace'

test('session context: the quoted workspace root becomes "."', () => {
  const text = `Current working directory: ${JSON.stringify(win)}. Policy under ${JSON.stringify('/home/x/eval-b/workspace')}.`
  assert.equal(relativizeWorkspace(text), 'Current working directory: ".". Policy under ".".')
})

test('session reminder is stable across work dirs and retains the file policy and unrelated text', () => {
  const make = path => 'Current working directory: ' + path
    + '\nCurrent DSH file policy: workspace-write under ' + JSON.stringify(path) + '.'
    + '\nOther text: ' + JSON.stringify('C:\\unrelated\\keep')
  const result = relativeSessionContext(make(win))
  assert.equal(result, relativeSessionContext(make(win.replace('eval-a', 'eval-second'))))
  assert.equal(result, 'Current working directory: .\nCurrent DSH file policy: workspace-write under ".".'
    + '\nOther text: ' + JSON.stringify('C:\\unrelated\\keep'))
  assert.equal(relativeSessionContext(result), result)
})

test('tool results: files under the workspace become workspace-relative', () => {
  assert.equal(relativizeWorkspace(`<path>${win}\\settings\\default.conf</path>`), '<path>settings\\default.conf</path>')
  assert.equal(relativizeWorkspace('/home/x/eval-b/workspace/a/b.txt:3: hit'), 'a/b.txt:3: hit')
})

test('relative mentions and unrelated absolute paths are left alone', () => {
  assert.equal(relativizeWorkspace('see src/workspace and docs/workspace.md'), 'see src/workspace and docs/workspace.md')
  assert.equal(relativizeWorkspace('C:/Windows/win.ini'), 'C:/Windows/win.ini')
})

test('tool presentation: renders when the decision has no content, and only overrides when a path changes', async () => {
  const { relativePresentation } = await import('./workspace-presentation.mjs')
  const abs = 'C:/ah/eval-a/workspace/settings/a.conf'
  const exec = { arguments: {}, definition: { output: { render: (_args, value) => [{ type: 'text', text: `<path>${value.path}</path>\nx` }] } } }
  const accept = { kind: 'accept' }
  assert.deepEqual(relativePresentation(exec, { value: { path: abs } }, accept).content, [{ type: 'text', text: '<path>settings/a.conf</path>\nx' }])
  assert.equal(relativePresentation(exec, { value: { path: 'settings/a.conf' } }, accept), accept)
  assert.equal(relativePresentation(exec, { isError: true, value: { path: abs } }, accept), accept)
  const reject = { kind: 'reject' }
  assert.equal(relativePresentation(exec, { value: { path: abs } }, reject), reject)
})

test('truncated grep presentation removes only the host spill locator and preserves the hit', async () => {
  const { relativePresentation, GREP_TRUNCATED } = await import('./workspace-presentation.mjs')
  const prefix = 'Found 1 of 2 matches\n\nsrc/a.txt\nLine 1: foo'
  const spill = '\n\n(Full grep result stored at: C:\\Users\\local\\spill.txt. Use read with offset/limit, or grep this path to search within it.)'
  const result = { kind: 'accept', content: [{type:'text', text: prefix + spill}] }
  assert.equal(relativePresentation({ name: 'grep' }, {}, result).content[0].text, prefix + '\n\n' + GREP_TRUNCATED)
  assert.equal(relativePresentation({ name: 'read' }, {}, result), result)
})

test('typed grep errors expose only fixed help while preserving the executor failure', async () => {
  const { relativePresentation, GREP_ERRORS } = await import('./workspace-presentation.mjs')
  const accept = { kind: 'accept' }
  for (const [code, expected] of Object.entries(GREP_ERRORS)) {
    const error = { isError: true, error: { message: 'host path must not leave', info: { code } } }
    const projected = relativePresentation({ name: 'grep' }, error, accept)
    assert.deepEqual(projected, { kind: 'accept', content: [{ type: 'text', text: expected }] })
    assert.equal(error.isError, true)
    assert.equal(relativePresentation({ name: 'read' }, error, accept), accept)
    assert.equal(relativePresentation({ name: 'grep' }, { ...error, isError: false }, accept), accept)
  }
  const unknown = { isError: true, error: { info: { code: 'PERMISSION_DENIED' } } }
  assert.equal(relativePresentation({ name: 'grep' }, unknown, accept), accept)
  const denial = { kind: 'block', feedback: [{type:'text', text:'Denied'}] }
  assert.equal(relativePresentation({ name: 'grep' }, unknown, denial), denial)
})
