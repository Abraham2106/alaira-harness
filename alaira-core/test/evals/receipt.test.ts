import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { computeSubject } from '../../src/evals/subject.ts'
import { makeReceipt, verifyReceipt } from '../../src/evals/receipt.ts'
import type { RunContext, Variant } from '../../src/evals/types.ts'

const run: RunContext = {
  runId: 'smoke', suiteHash: 'a'.repeat(64), policyHash: 'b'.repeat(64), subjectDigest: 'c'.repeat(64),
  profileDigest: 'd'.repeat(64), evaluatorFingerprint: 'e'.repeat(64), hostDigest: 'f'.repeat(64),
  judgeCalibrated: true, judgeFingerprint: '1'.repeat(64),
}
const variant: Variant = { key: 'local', provider: 'llama.cpp', model: 'model', pricing: { kind: 'local' } }
const now = '2026-11-25T12:00:00.000Z'
const fixture = {
  createdAt: '2026-11-24T12:00:00.000Z', coreCommit: 'a'.repeat(40), context: run,
  variantKey: variant.key, provider: variant.provider, model: variant.model, runs: ['2'.repeat(64)],
  passed: 9, required: 9, criticalFailures: 0, infraErrors: 0, missing: 0, pending: 0,
}

test('verifies a passing receipt against every evidence identity and floor', () => {
  const receipt = makeReceipt(fixture)
  assert.deepEqual(verifyReceipt(receipt, run, variant, true, 9, now), receipt)
  for (const field of ['suiteHash', 'policyHash', 'subjectDigest', 'profileDigest', 'evaluatorFingerprint',
    'hostDigest', 'judgeFingerprint'] as const) {
    assert.throws(() => verifyReceipt(receipt, { ...run, [field]: '3'.repeat(64) }, variant, true, 9, now),
      /RECEIPT_CONTEXT/)
  }
  assert.throws(() => verifyReceipt(receipt, run, variant, true, 10, now), /RECEIPT_SMOKE_POLICY/)
  assert.throws(() => verifyReceipt(receipt, run, variant, false, 9, now), /RECEIPT_POLICY_DRAFT/)
  assert.throws(() => verifyReceipt(receipt, run, { ...variant, model: 'other' }, true, 9, now), /RECEIPT_VARIANT/)
  assert.throws(() => verifyReceipt({ ...receipt, passed: 10 }, run, variant, true, 9, now), /RECEIPT_DIGEST/)
})

test('rejects missing, failed, future, old or duplicated confirmation evidence', () => {
  for (const fields of [{ passed: 8 }, { pending: 1 }, { criticalFailures: 1 }, { infraErrors: 1 }, { missing: 1 }]) {
    const receipt = makeReceipt({ ...fixture, ...fields })
    assert.equal(receipt.decision, 'fail')
    assert.throws(() => verifyReceipt(receipt, run, variant, true, 9, now), /RECEIPT_FAILED/)
  }
  for (const createdAt of ['2026-11-25T12:06:00.000Z', '2026-11-11T11:59:00.000Z']) {
    const receipt = makeReceipt({ ...fixture, createdAt })
    assert.throws(() => verifyReceipt(receipt, run, variant, true, 9, now), /RECEIPT_AGE/)
  }
  const digest = fixture.runs[0]!
  assert.throws(() => verifyReceipt(makeReceipt({ ...fixture, runs: [digest, digest] }), run, variant, true, 9, now),
    /RECEIPT_SMOKE_POLICY/)
})

test('Git subject ignores unrelated commits and rejects dirty or ignored watched inputs', context => {
  const root = mkdtempSync(join(tmpdir(), 'alaira product subject '))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
  const watched = join(root, 'src/evals')
  const file = join(watched, 'watched.ts')
  mkdirSync(watched, { recursive: true })
  git('init')
  git('config', 'user.name', 'Fixture')
  git('config', 'user.email', 'fixture@example.test')
  writeFileSync(file, 'export const version = 1\n')
  writeFileSync(join(root, '.gitignore'), 'src/evals/local.tmp\n')
  git('add', '.')
  git('commit', '-m', 'Fixture root')
  const first = computeSubject(root)
  writeFileSync(join(root, 'README.md'), 'Unrelated documentation\n')
  git('add', '.')
  git('commit', '-m', 'Update documentation')
  assert.equal(computeSubject(root).digest, first.digest)
  assert.notEqual(computeSubject(root).commit, first.commit)
  writeFileSync(join(watched, 'local.tmp'), 'ignored')
  assert.throws(() => computeSubject(root), /DIRTY_SUBJECT/)
  rmSync(join(watched, 'local.tmp'))
  writeFileSync(file, 'export const version = 2\n')
  assert.throws(() => computeSubject(root), /DIRTY_SUBJECT/)
  git('add', '.')
  git('commit', '-m', 'Update subject')
  assert.notEqual(computeSubject(root).digest, first.digest)
})
