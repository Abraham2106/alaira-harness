import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acquireRoundLock, ReceiptStore, type AttemptKey, type AttemptReceipt } from './receipts.ts'
import { EXIT_CODE, runRound, type AttemptSignal } from './runner.ts'

const tasks = ['t1', 't2', 't3']
const storeAt = () => { const path = join(mkdtempSync(join(tmpdir(), 'round-')), 'receipts.jsonl'); return { path, open: () => new ReceiptStore(path, 'plan-a') } }
const ok = (k: AttemptKey, status: 'pass' | 'fail' = 'pass', total = 1000): AttemptReceipt => ({ ...k, status, wallMs: 1,
  usage: { inputTokens: total - 10, outputTokens: 10 }, cost: { unit: 'tokens', total, modelCalls: 2, complete: true }, policyAudit: { state: 'complete', violations: 0 } })
const infra = (k: AttemptKey, category: string): AttemptReceipt => ({ ...k, status: 'infra', category, wallMs: 1, cost: null })

/** Scripted attempt port: a list of signals consumed in call order; 'ok' produces a pass. */
function port(script: (AttemptSignal | 'fail')[]) {
  const calls: AttemptKey[] = []
  return { calls, attempt: async (k: AttemptKey) => {
    calls.push(k)
    const step = script.shift() ?? 'ok'
    if (step === 'ok') return { receipt: ok(k), signal: 'ok' as const }
    if (step === 'fail') return { receipt: ok(k, 'fail'), signal: 'ok' as const }
    return { receipt: infra(k, step), signal: step }
  } }
}

test('pairs alternate order by task and complete', async () => {
  const s = storeAt(), p = port([])
  const out = await runRound({ tasks, store: s.open(), attempt: p.attempt, taskTokenBudget: 120000 })
  assert.deepEqual(out, { terminal: 'complete', completePairs: 3, of: 3 })
  assert.deepEqual(p.calls.map(c => c.arm), ['base', 'candidate', 'candidate', 'base', 'base', 'candidate'])
})

test('a daily 429 pauses; a new window resumes without repeating complete attempts', async () => {
  const s = storeAt()
  const first = await runRound({ tasks, store: s.open(), attempt: port(['ok', 'ok', 'rate-limit-daily']).attempt, taskTokenBudget: 120000 })
  assert.equal(first.terminal, 'paused-daily')
  assert.equal(EXIT_CODE[first.terminal], 75)
  const p = port([])
  const second = await runRound({ tasks, store: s.open(), attempt: p.attempt, taskTokenBudget: 120000 })
  assert.equal(second.terminal, 'complete')
  assert.equal(p.calls.length, 4, 'only the four missing attempts run')
  const rows = readFileSync(s.path, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => r.status === 'pass')
  assert.equal(new Set(rows.map(r => `${r.task}|${r.arm}|${r.attempt}`)).size, rows.length, 'no duplicate complete attempts')
})

test('a transient 429 and an egress refusal stop with their own terminals', async () => {
  assert.equal((await runRound({ tasks, store: storeAt().open(), attempt: port(['rate-limit-transient']).attempt, taskTokenBudget: 1 })).terminal, 'paused-transient')
  const blocked = await runRound({ tasks, store: storeAt().open(), attempt: port(['ok', 'egress-blocked']).attempt, taskTokenBudget: 1 })
  assert.equal(blocked.terminal, 'egress-blocked')
  assert.equal(EXIT_CODE[blocked.terminal], 76)
})

test('three infrastructure failures in a row stop the window; isolated ones do not', async () => {
  assert.equal((await runRound({ tasks, store: storeAt().open(), attempt: port(['infra', 'infra', 'infra']).attempt, taskTokenBudget: 1 })).terminal, 'paused-transient')
  const out = await runRound({ tasks, store: storeAt().open(), attempt: port(['infra', 'ok', 'infra']).attempt, taskTokenBudget: 1 })
  assert.equal(out.terminal, 'incomplete')
})

test('control: one extra base attempt after a verified base failure within budget', async () => {
  const p = port(['fail'])
  await runRound({ tasks: ['t1'], store: storeAt().open(), attempt: p.attempt, taskTokenBudget: 120000 })
  assert.deepEqual(p.calls.map(c => `${c.arm}${c.attempt}`), ['base1', 'base2', 'candidate1'])
})


test('control overrun or an incomplete retry cannot close a window', async () => {
  for (const retry of ['over', 'incomplete'] as const) {
    const store = storeAt().open()
    let available = -1
    const outcome = await runRound({ tasks: ['t1'], store, taskTokenBudget: 120000, attempt: async (key, remaining) => {
      if (key.attempt === 2) {
        available = remaining
        return retry === 'over' ? { receipt: ok(key, 'pass', 100000), signal: 'ok' }
          : { receipt: infra(key, 'test'), signal: 'infra' }
      }
      return { receipt: ok(key, key.arm === 'base' ? 'fail' : 'pass', 50000), signal: 'ok' }
    } })
    assert.equal(available, 70000)
    assert.equal(outcome.completePairs, 1)
    assert.equal(outcome.terminal, 'incomplete')
  }
})

test('a second launcher cannot acquire the receipt lock', () => {
  const path = storeAt().path + '.lock'
  const release = acquireRoundLock(path)
  try { assert.throws(() => acquireRoundLock(path), /EEXIST/) }
  finally { release() }
  acquireRoundLock(path)()
})
