import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createQueue, fileTotals, splitUnread, splitUnresolved, totals, withDecisions } from './manual-context-review-queue.mjs'

const blob = 'a'.repeat(40)
const path = 'docs/spec.md'
const row = { path, blob, scope: 'active-architecture-spec', claims: [
  { startLine: 1, endLine: 2, status: 'inferred', category: 'judgment' },
  { startLine: 3, endLine: 3, status: 'inferred', category: 'code-restatement' },
  { startLine: 4, endLine: 5, status: 'reviewed', category: 'judgment' },
  { startLine: 6, endLine: 7, status: 'inferred', category: 'needs-review' },
] }
const setup = () => createQueue([JSON.stringify(row)])
const file = (claims, b = blob) => ({ path: 'manual-wave-01-test.json', text: JSON.stringify({ files: [{ path, blob: b, claims }] }) })

test('rollup distinguishes previously reviewed, read but unresolved, decided, and unread', () => {
  const rows = withDecisions(setup(), [file([[1, 2, 'judgment', 'Requires a current human decision.'], [3, 3, 'needs-review', 'No observed owner.']])])
  assert.deepEqual(totals(rows), { baselineBlocks: 3, decided: 1, readUnresolved: 1, unread: 1 })
})

test('rejects grouped, moved, changed, previously reviewed and duplicate ranges', () => {
  for (const rows of [
    [file([[1, 3, 'judgment', 'Group.']])],
    [file([[1, 1, 'judgment', 'Partial.']])],
    [file([[1, 2, 'judgment', 'Stale.']], 'b'.repeat(40))],
    [file([[4, 5, 'judgment', 'Already reviewed.']])],
  ]) assert.throws(() => withDecisions(setup(), rows), /exact pending range/)
  assert.throws(() => withDecisions(setup(), [file([[1, 2, 'judgment', 'One.']]), file([[1, 2, 'judgment', 'Two.']])]), /twice/)
})

test('rejects an impossible anchor before counting it as a block', () => {
  const invalid = { ...row, claims: [{ ...row.claims[0], endLine: 0 }] }
  assert.throws(() => createQueue([JSON.stringify(invalid)]), /invalid baseline range/)
})

test('assigns disjoint batches and excludes previously read and unresolved blocks', () => {
  const rows = withDecisions(setup(), [file([[3, 3, 'needs-review', 'The dated source is missing.']])])
  assert.deepEqual([...splitUnread(rows, 1, 'docs/')].map(batch => batch.map(block => block.startLine)), [[1], [6]])
  assert.deepEqual([...splitUnread(rows, 1, 'alaira/')], [])
})

test('counts only fully read files and keeps read-but-unresolved separate', () => {
  const rows = [
    { path: 'partial.md', status: 'decided' }, { path: 'partial.md', status: 'unread' },
    { path: 'unknown.md', status: 'read-unresolved' }, { path: 'finished.md', status: 'decided' },
  ]
  assert.deepEqual(fileTotals(rows), { filesWithBaselineBlocks: 3, filesRead: 2, filesDecided: 1, filesStillUnread: 1 })
})

test('lists explicitly unresolved claims, with reasons, without counting unread claims', () => {
  const rows = withDecisions(setup(), [file([[3, 3, 'needs-review', 'The dated source is missing.']])])
  const [[claim]] = [...splitUnresolved(rows, 10, 'docs/')]
  assert.equal(claim.startLine, 3)
  assert.equal(claim.basis, 'The dated source is missing.')
  assert.deepEqual([...splitUnresolved(rows, 10, 'alaira/')], [])
})
