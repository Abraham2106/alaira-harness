import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply } from './scout-read-surface.mjs'

test('installs a scoped restriction, never edits policy, and propagates admission failures', () => {
  let handler
  const ctx = { on(event, fn) { assert.equal(event,'agent/created');handler=fn } }
  assert.doesNotThrow(() => apply(ctx))
  let options
  handler({ agent:{ ctx:{ tools:{ restrict(v){options=v} } } } })
  assert.deepEqual(options, {allow:['read','glob','grep']})
  assert.throws(() => handler({agent:{ctx:{tools:{restrict(){throw Error('missing read')}}}}}), /missing read/)
})
