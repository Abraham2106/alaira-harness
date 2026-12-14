import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contrasts } from './contrast.mjs'

const cells = ['00', '11', '01', '10'].map((arm, index) => ({
  arm, audited: 8, passed: 0, promoted: false, distinctEdits: arm.startsWith('1') ? 2 : 1,
  bytes: [10, 40, 15, 20][index], tokens: 68,
}))

test('estimate paired effects by arm, independent of execution order', () => {
  const expected = {
    distinctEdits: { history: 1, meter: 0, interaction: 0 },
    bytes: { history: 17.5, meter: 12.5, interaction: 15 },
    tokens: { history: 0, meter: 0, interaction: 0 },
  }
  assert.deepEqual(contrasts(cells), expected)
  assert.deepEqual(contrasts(cells.toReversed()), expected)
})

test('an invalid trial invalidates the entire block', () => {
  assert.throws(() => contrasts(cells.slice(1)))
  for (const change of [{ arm: '11' }, { arm: '02' }, { failed: true }, { tokens: null }, { bytes: 0 },
    { promoted: true }, { passed: 1 }, { audited: 7 }, { distinctEdits: 3 }]) {
    assert.throws(() => contrasts([{ ...cells[0], ...change }, ...cells.slice(1)]))
  }
})
