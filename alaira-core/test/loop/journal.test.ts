import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, onTestFinished } from '../harness.ts'
import { SelfImprovingJournal } from '../../src/loop/journal.ts'

it.each(['payload', 'sequence'] as const)('rejects altered %s before trusting a persisted promotion intent', async (field) => {
  const prefix = join(tmpdir(), 'alaira-journal-integrity-')
  const root = await mkdtemp(prefix)
  const path = join(root, 'journal.sqlite')
  await expect(SelfImprovingJournal.readSnapshot(path)).rejects.toThrow('ENOENT')
  const journal = await SelfImprovingJournal.open(path)
  const handles = [journal]
  onTestFinished(async () => {
    for (const handle of handles) handle.close()
    if (!root.startsWith(prefix)) throw new Error('Refusing cleanup outside owned journal fixture')
    await rm(root, { recursive: true, force: true })
  })
  const original = journal.appendStep('campaign', 1, 'promotion_intent', { profileDigest: 'a'.repeat(64) })
  journal.close()
  expect(await SelfImprovingJournal.readSnapshot(path)).toEqual([original])
  const db = new DatabaseSync(path)
  try {
    db.exec('DROP TRIGGER journal_no_update')
    const modified = field === 'payload' ? { ...original, payload: { ...original.payload, profileDigest: 'b'.repeat(64) } }
      : { ...original, sequence: 2 }
    db.prepare('UPDATE journal_steps SET sequence = ?, record = ?').run(field === 'sequence' ? 2 : 1, JSON.stringify(modified))
    db.exec(`CREATE TRIGGER journal_no_update BEFORE UPDATE ON journal_steps BEGIN
      SELECT RAISE(ABORT,'journal steps are append-only'); END`)
  } finally { db.close() }
  await expect(SelfImprovingJournal.readSnapshot(path)).rejects.toThrow('journal-untrusted')
  await expect(SelfImprovingJournal.open(path)).rejects.toThrow('journal-untrusted')
})

it('coordinates append sequences and idempotent promotion across two connections', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-journal-connections-'))
  const path = join(root, 'journal.sqlite')
  const a = await SelfImprovingJournal.open(path)
  const b = await SelfImprovingJournal.open(path)
  onTestFinished(async () => { a.close(); b.close(); await rm(root, { recursive: true, force: true }) })
  const first = a.appendStep('campaign', 1, 'round_start')
  const second = b.appendStep('campaign', 1, 'evaluate')
  const third = a.appendStep('campaign', 1, 'round_complete', { decision: 'kept' })
  expect([first.sequence, second.sequence, third.sequence]).toEqual([1, 2, 3])
  expect(b.readSteps()).toEqual([first, second, third])
  const key = a.promotionKey('campaign', 1, 'promote', 'a'.repeat(64))
  a.commitPromotion(key, 1)
  b.commitPromotion(key, 1)
  expect(() => b.commitPromotion(key, 2)).toThrow('round does not match')
  expect(a.listPromotionKeys()).toEqual([key])
})

it('refuses to publish against a prefix that was restored to an older checkpoint on another connection', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-journal-truncation-'))
  const path = join(root, 'journal.sqlite')
  const journal = await SelfImprovingJournal.open(path)
  const peer = await SelfImprovingJournal.open(path)
  const db = new DatabaseSync(path)
  onTestFinished(async () => { db.close(); peer.close(); journal.close(); await rm(root, { recursive: true, force: true }) })
  journal.appendStep('campaign', 1, 'round_start')
  peer.appendStep('campaign', 1, 'evaluate')
  expect(journal.readSteps()).toHaveLength(2)
  db.exec(`BEGIN IMMEDIATE; DROP TRIGGER journal_no_delete;
    DELETE FROM journal_steps WHERE sequence=2;
    CREATE TRIGGER journal_no_delete BEFORE DELETE ON journal_steps BEGIN
      SELECT RAISE(ABORT,'journal steps are append-only'); END;
    COMMIT;`)
  expect(() => journal.appendStep('campaign', 1, 'promotion_intent')).toThrow('verified prefix truncated')
  expect(db.prepare('SELECT count(*) AS n FROM journal_steps').get()?.n).toBe(1)
})

it('adopts exact legacy metadata without resetting an unrelated database', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-journal-adopt-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const path = join(root, 'legacy.sqlite')
  const journal = await SelfImprovingJournal.open(path)
  const row = journal.appendStep('campaign', 1, 'evaluate', { witnesses: { count: 4 } })
  journal.close()

  const legacy = new DatabaseSync(path)
  legacy.exec('PRAGMA application_id=0')
  legacy.close()
  const adopted = await SelfImprovingJournal.open(path)
  try { expect(adopted.readSteps()).toEqual([row]) } finally { adopted.close() }

  const otherPath = join(root, 'other.sqlite')
  const other = new DatabaseSync(otherPath)
  try {
    other.exec('CREATE TABLE not_the_journal(id INTEGER PRIMARY KEY); PRAGMA user_version=2')
    await expect(SelfImprovingJournal.open(otherPath)).rejects.toThrow('unexpected database identity')
    expect(other.prepare('PRAGMA user_version').get()?.user_version).toBe(2)
    expect(other.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe('delete')
  } finally { other.close() }
})

it('freezes and serializes the exact accepted payload without a caller-owned alias', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-journal-snapshot-'))
  const journal = await SelfImprovingJournal.open(join(root, 'journal.sqlite'))
  onTestFinished(async () => { journal.close(); await rm(root, { recursive: true, force: true }) })
  const payload = { stats: { measured: 3 } }
  const record = journal.appendStep('campaign', 1, 'evaluate', payload)
  payload.stats.measured = 99
  expect(record.payload).toMatchObject({ stats: { measured: 3 } })
  expect(Object.isFrozen(record.payload.stats)).toBe(true)
  expect(journal.readSteps()).toEqual([record])
})
