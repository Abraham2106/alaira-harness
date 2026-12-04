import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteDriftStore } from '../../src/evals/drift-store.ts'
import type { DriftPoint } from '../../src/evals/drift.ts'

function rootForTest(): string {
  return mkdtempSync(join(tmpdir(), 'alaira drift store '))
}

function sample(
  date: string,
  passed: number,
  changes: Partial<Pick<DriftPoint, 'series' | 'graded' | 'unknown' | 'contextDigest' | 'modelDigest' | 'profileDigest'>> = {},
): DriftPoint {
  return {
    date,
    series: changes.series ?? 'canary',
    passed,
    graded: changes.graded ?? 20,
    unknown: changes.unknown ?? 0,
    contextDigest: changes.contextDigest ?? 'judge-rubric-suite-canary',
    ...(changes.modelDigest === undefined ? {} : { modelDigest: changes.modelDigest }),
    ...(changes.profileDigest === undefined ? {} : { profileDigest: changes.profileDigest }),
  }
}

const evidenceA = 'a'.repeat(64)
const evidenceB = 'b'.repeat(64)

test('inserts a point once and identical writes are idempotent', t => {
  const root = rootForTest()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = new SqliteDriftStore(join(root, 'drift.sqlite'))
  try {
    const point = sample('2026-04-10', 18)
    assert.equal(store.put(point, evidenceA), true)
    assert.equal(store.put(point, evidenceA), false)
    assert.deepEqual(store.list('canary'), [point])
    assert.deepEqual(store.list('live'), [])
  } finally {
    store.close()
  }
})

test('rejects different point or evidence for the same series and date', t => {
  const root = rootForTest()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = new SqliteDriftStore(join(root, 'drift.sqlite'))
  try {
    const original = sample('2026-04-10', 18)
    assert.equal(store.put(original, evidenceA), true)
    assert.throws(() => store.put(original, evidenceB), /different evidence/)
    assert.throws(() => store.put(sample('2026-04-10', 17), evidenceA), /different evidence/)
  } finally {
    store.close()
  }
})

test('reopens and lists persisted history in date order', t => {
  const root = rootForTest()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const path = join(root, 'drift.sqlite')
  const earlier = sample('2026-04-09', 16, { modelDigest: 'model-a', profileDigest: 'profile-a' })
  const later = sample('2026-04-10', 18, { modelDigest: 'model-b', profileDigest: 'profile-b' })

  const first = new SqliteDriftStore(path)
  try {
    assert.equal(first.put(later, evidenceB), true)
    assert.equal(first.put(earlier, evidenceA), true)
  } finally {
    first.close()
  }

  const reopened = new SqliteDriftStore(path)
  try {
    assert.deepEqual(reopened.list('canary'), [earlier, later])
    assert.ok(Object.isFrozen(reopened.list('canary')))
    assert.ok(Object.isFrozen(reopened.list('canary')[0]))
  } finally {
    reopened.close()
  }
})

test('rejects a foreign SQLite database', t => {
  const root = rootForTest()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const path = join(root, 'foreign.sqlite')
  const foreign = new DatabaseSync(path)
  foreign.exec('CREATE TABLE unrelated(value TEXT)')
  foreign.close()

  assert.throws(() => new SqliteDriftStore(path), /different application/)
})

test('requires an absolute database path', () => {
  assert.throws(() => new SqliteDriftStore('relative/drift.sqlite'), /absolute/)
})

test('rejects malformed points and evidence digests', t => {
  const root = rootForTest()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = new SqliteDriftStore(join(root, 'drift.sqlite'))
  try {
    assert.throws(() => store.put(sample('2026-02-30', 17), evidenceA))
    assert.throws(() => store.put(sample('2026-04-10', 21), evidenceA))
    assert.throws(() => store.put(sample('2026-04-10', 17, { graded: 20, unknown: 4 }), evidenceA))
    assert.throws(() => store.put(sample('2026-04-10', 17), 'not-a-digest'))
  } finally {
    store.close()
  }
})

test('rejects tampered persisted point content', t => {
  const root = rootForTest()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const path = join(root, 'drift.sqlite')
  const store = new SqliteDriftStore(path)
  const point = sample('2026-04-10', 18)
  store.put(point, evidenceA)
  store.close()

  const tamper = new DatabaseSync(path)
  try {
    tamper.prepare('UPDATE drift_points SET point_json=?').run(JSON.stringify({ ...point, passed: 17 }))
  } finally {
    tamper.close()
  }

  const reopened = new SqliteDriftStore(path)
  try {
    assert.throws(() => reopened.list('canary'), /content hash mismatch/)
  } finally {
    reopened.close()
  }
})

test('rejects a symbolic-link database path', t => {
  const root = rootForTest()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const regularPath = join(root, 'regular.sqlite')
  const linkPath = join(root, 'linked.sqlite')
  writeFileSync(regularPath, '')
  try {
    symlinkSync(regularPath, linkPath, 'file')
  } catch (error) {
    if (error instanceof Error && 'code' in error && ['EPERM', 'EACCES'].includes(String(error.code))) {
      t.skip('Host does not permit symbolic link creation')
      return
    }
    throw error
  }

  assert.throws(() => new SqliteDriftStore(linkPath), /regular drift database file/)
})
