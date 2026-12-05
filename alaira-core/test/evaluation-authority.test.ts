import { equal, throws } from 'node:assert/strict'
import { test } from 'node:test'
import { evaluationFence } from '../src/tasks/evaluation-authority.ts'

test('strict monotonic cutoff is independent of whether the event-loop timer fired', () => {
  const control = new AbortController()
  let now = 100
  const fence = evaluationFence({ signal: control.signal, alive: () => true }, 80, () => now)
  now = 179
  fence.assertLive()
  now = 180
  equal(fence.signal.aborted, false)
  throws(fence.assertLive, { name: 'TimeoutError' })
  now = 181
  throws(fence.assertLive, { name: 'TimeoutError' })
})
test('lease revocation without an abort cannot pass a fence', () => {
  let live = true
  const fence = evaluationFence({ signal: new AbortController().signal, alive: () => live }, 80, () => 100)
  fence.assertLive()
  live = false
  throws(fence.assertLive, /authority was revoked/)
})
