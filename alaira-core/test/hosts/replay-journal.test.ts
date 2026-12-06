import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ReplayJournal, replayKey } from '../../src/hosts/dsh-sdk/replay-journal.ts'

const base = { taskId: 't1', taskVersion: '1.0.0', manifestHash: 'h', profile: 'p', evaluatorFingerprint: 'f', provider: 'openrouter', model: 'm', maxTokens: 4096 }
const result = (status: 'pass' | 'fail', total = 100, complete = true, audit: 'complete' | 'incomplete' = 'complete') => ({
  cost: { unit: 'tokens' as const, total, modelCalls: 2, complete }, verification: { status } as never,
  policyAudit: { state: audit, violations: 0 } as never, usage: { inputTokens: total - 10, outputTokens: 10 } })
const fresh = () => join(mkdtempSync(join(tmpdir(), 'replay-')), 'journal.jsonl')

test('identity: any change in task, profile bytes, fingerprint, model or limit is a different key', () => {
  const k = replayKey(base)
  for (const change of [{ taskId: 't2' }, { manifestHash: 'h2' }, { profile: 'p ' }, { evaluatorFingerprint: 'g' }, { model: 'n' }, { maxTokens: 1024 }]) {
    assert.notEqual(replayKey({ ...base, ...change }), k, JSON.stringify(change))
  }
})

test('coverage and accounting: a reopened journal replays recorded results with their original cost, in order', () => {
  const path = fresh(), k = replayKey(base)
  const first = new ReplayJournal(path)
  first.append(k, result('pass', 120), true)
  first.append(k, result('fail', 300), true)
  const again = new ReplayJournal(path)
  assert.deepEqual(again.take(k)?.cost, { unit: 'tokens', total: 120, modelCalls: 2, complete: true })
  assert.equal(again.take(k)?.verification.status, 'fail')
  assert.equal(again.take(k), undefined, 'a third repetition must run')
  assert.equal(again.replayed, 2)
})

test('incomplete cost, incomplete audit or error status are never recorded', () => {
  const path = fresh(), k = replayKey(base), j = new ReplayJournal(path)
  j.append(k, result('pass', 100, false), true)
  j.append(k, result('pass', 100, true, 'incomplete'), true)
  j.append(k, { ...result('pass'), verification: { status: 'error' } as never }, true)
  assert.equal(new ReplayJournal(path).take(k), undefined)
})

test('a tampered row fails closed', () => {
  const path = fresh(), k = replayKey(base)
  new ReplayJournal(path).append(k, result('fail', 100), true)
  writeFileSync(path, readFileSync(path, 'utf8').replace('"fail"', '"pass"'))
  assert.throws(() => new ReplayJournal(path), /digest mismatch/)
})
