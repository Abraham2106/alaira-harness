import assert from 'node:assert/strict'

/** One observation per cell. Descriptive contrasts only, no independent replicates. */
export function contrasts(rows) {
  assert.equal(rows.length, 4, 'incomplete factorial block')
  const cells = new Map()
  for (const row of rows) {
    assert.match(row.arm, /^[01]{2}$/)
    assert.ok(!cells.has(row.arm), 'duplicate arm')
    assert.equal(row.failed, undefined)
    assert.equal(row.audited, 8)
    assert.equal(row.passed, 0)
    assert.equal(row.promoted, false)
    assert.ok([1, 2].includes(row.distinctEdits))
    for (const count of [row.bytes, row.tokens]) assert.ok(Number.isSafeInteger(count) && count > 0)
    cells.set(row.arm, row)
  }
  const effects = metric => {
    const [a, b, c, d] = ['00', '01', '10', '11'].map(arm => cells.get(arm)[metric])
    return {
      history: ((c - a) + (d - b)) / 2,
      meter: ((b - a) + (d - c)) / 2,
      interaction: (d - c) - (b - a),
    }
  }
  return { distinctEdits: effects('distinctEdits'), bytes: effects('bytes'), tokens: effects('tokens') }
}
