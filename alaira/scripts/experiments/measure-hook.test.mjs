import assert from 'node:assert/strict'
import test from 'node:test'
import { decideFixture, measureFixture, summarizeMs } from './measure-hook.mjs'

test('summarizes samples without sorting the caller array in place', () => {
  const values = [80, 8, 3, 2, 1]
  assert.deepEqual(summarizeMs(values), { count: 5, p50: 3, p95: 80 })
  assert.deepEqual(values, [80, 8, 3, 2, 1])
  assert.throws(() => summarizeMs([NaN]), RangeError)
})

test('invalid fixture input does not produce an allow', () => {
  assert.equal(decideFixture('null'), 'invalid')
  assert.equal(decideFixture('{"operation":"read","record":3}'), 'invalid')
  assert.equal(decideFixture('{"operation":"write","record":"fixture-01"}'), 'deny')
  assert.throws(() => measureFixture(0), RangeError)
})

test('checks cross-language parity and labels clocks as synthetic', () => {
  const r = measureFixture(5)
  assert.equal(r.parityCases, 5)
  assert.equal(r.milliseconds.pythonProcess.count, 5)
  assert.equal(r.milliseconds.nodeInProcess.count, 5)
  assert.equal(r.evidence, 'synthetic-fixture-only')
  assert.equal(r.productionHookMeasured, false)
  assert.equal(r.realModelRuns, 0)
})
