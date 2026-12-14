import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, onTestFinished } from 'vitest'
import { SelfImprovingJournal } from '../src/journal.ts'

it.each(['payload', 'sequence'] as const)('rejects altered %s before trusting a persisted promotion intent', async (field) => {
  const prefix = join(tmpdir(), 'alaira-journal-integrity-')
  const root = await mkdtemp(prefix)
  const path = join(root, 'journal.sqlite')
  const journal = await SelfImprovingJournal.open(path)
  onTestFinished(async () => {
    journal.close()
    if (!root.startsWith(prefix)) throw new Error('Refusing cleanup outside owned journal fixture')
    await rm(root, { recursive: true, force: true })
  })
  const original = journal.appendStep('campaign', 1, 'promotion_intent', { profileDigest: 'a'.repeat(64) })
  journal.close()
  const db = new DatabaseSync(path)
  try {
    // Restore the original schema so opening the journal reaches record verification.
    const trigger = db.prepare("SELECT sql FROM sqlite_schema WHERE type = 'trigger' AND name = 'journal_no_update'").get()?.sql
    if (typeof trigger !== 'string') throw new Error('Missing journal update trigger')
    db.exec('DROP TRIGGER journal_no_update')
    const modified = field === 'payload' ? { ...original, payload: { ...original.payload, profileDigest: 'b'.repeat(64) } }
      : { ...original, sequence: 2 }
    db.prepare('UPDATE journal_steps SET sequence = ?, record = ?').run(field === 'sequence' ? 2 : 1, JSON.stringify(modified))
    db.exec(trigger)
  } finally { db.close() }
  await expect(SelfImprovingJournal.open(path)).rejects.toThrow(/^journal-untrusted$/)
})
