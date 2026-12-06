import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openGenerationBudget } from './persistent-budget.mjs'
import { generationUsage } from '../egress/generation-usage.mjs'
const fresh = () => join(mkdtempSync(join(tmpdir(), 'alaira-reservation-')), 'meter.jsonl')
const options = { identity: 'mock-tinsel-route', cap: 120, upperBound: () => 100 }

test('reserves before dispatch; exact settled usage permits a later call, a crash does not', () => {
  const path = fresh()
  const original = openGenerationBudget(path, options)
  const settle = original.reserve({})
  assert.equal(original.snapshot().charged, 100)
  assert.equal(original.reserve({}), null, 'parallel generation cannot overspend')
  assert.equal(openGenerationBudget(path, options).reserve({}), null, 'unsettled charge survives restart')
  settle(12)
  const reopened = openGenerationBudget(path, options)
  assert.equal(reopened.snapshot().charged, 12)
  assert.equal(typeof reopened.reserve({}), 'function', 'next turn fits after verified usage')
  assert.throws(() => openGenerationBudget(path, { ...options, identity: 'other-patch' }), /identity mismatch/)
})

test('missing accounting never releases budget and over-bound usage poisons future admission', () => {
  const lost = openGenerationBudget(fresh(), options)
  lost.reserve({})(undefined)
  assert.equal(lost.snapshot().unsettled, 1)
  assert.equal(lost.reserve({}), null)
  const bad = openGenerationBudget(fresh(), options)
  bad.reserve({})(101)
  assert.equal(bad.snapshot().charged, 101)
  assert.equal(bad.snapshot().discrepant, true)
  assert.equal(bad.reserve({}), null)
})

test('stream accounting needs complete SSE, internally consistent usage and a single terminal', () => {
  const probe = (chunks) => { const parser = generationUsage(); chunks.forEach(chunk => parser.push(Buffer.from(chunk))); return parser.finish() }
  const frame = 'data: {"usage":{"prompt_tokens":8,"completion_tokens":4,"total_tokens":12}}\r\n\r\n'
  assert.equal(probe([frame.slice(0,20), frame.slice(20),'data: [DONE]\r\n\r\n']),12)
  assert.equal(probe([frame]), undefined)
  assert.equal(probe([frame.replace('12','11'),'data: [DONE]\n\n']), undefined)
  assert.equal(probe([frame,frame.replace('8','9').replace('12','13'),'data: [DONE]\n\n']), undefined)
  assert.equal(probe([frame,'data: {"error":{"message":"interrupted"}}\n\n','data: [DONE]\n\n']), undefined)
})
