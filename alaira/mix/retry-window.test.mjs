import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rateLimitDeadline } from './retry-window.mjs'
test('waits 15 minutes without imposing a calendar reset',()=>{
  assert.equal(new Date(rateLimitDeadline({at:'2026-12-06T22:02:13.000Z',rateLimit:'daily'})).toISOString(),'2026-12-06T22:17:13.000Z')
})
test('preserves a later Retry-After and refuses inconsistent evidence',()=>{
  assert.equal(rateLimitDeadline({at:'1970-01-01T00:00:00Z',retryAfterSeconds:7200}),7200000)
  assert.throws(()=>rateLimitDeadline({at:'bad'}),/invalid/)
})
