/** Integrity caching avoids rereading weights without trusting modified files. */
import { createHash } from 'node:crypto'
import { mkdtemp, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import * as library from '../src/library.ts'
import { VerifiedModels } from '../src/model-verification.ts'

vi.mock('../src/library.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/library.ts')>()
  return { ...actual, sha256File: vi.fn(actual.sha256File) }
})
const roots: string[] = []
afterEach(async () => { vi.clearAllMocks(); for (const path of roots.splice(0)) await rm(path, { recursive: true, force: true }) })

async function model() {
  const root = await mkdtemp(join(tmpdir(), 'alaira-verified-')); roots.push(root)
  const path = join(root, 'model.gguf')
  const content = 'GGUFverified'
  await writeFile(path, content)
  return { path, size: content.length, sha256: createHash('sha256').update(content).digest('hex') }
}

it('hashes an unchanged file once across concurrent callers and repeated requests', async () => {
  const entry = await model(); const subject = new VerifiedModels()
  expect(await Promise.all([subject.verify(entry), subject.verify(entry)])).toEqual([entry, entry])
  expect(await subject.verify(entry)).toBe(entry)
  expect(library.sha256File).toHaveBeenCalledTimes(1)
})

it('rejects same-size tampering even when the previous modification time is restored', async () => {
  const entry = await model(); const subject = new VerifiedModels()
  await subject.verify(entry)
  const before = await stat(entry.path)
  await writeFile(entry.path, 'GGUFtampered')
  await utimes(entry.path, before.atime, before.mtime)
  await expect(subject.verify(entry)).rejects.toThrow('integrity changed')
  expect(library.sha256File).toHaveBeenCalledTimes(2)
})

it('checks a replaced file and does not cache failed verification', async () => {
  const entry = await model(); const subject = new VerifiedModels()
  await subject.verify(entry)
  const replacement = `${entry.path}.new`
  await writeFile(replacement, 'GGUFtampered')
  await rename(replacement, entry.path)
  await expect(subject.verify(entry)).rejects.toThrow('integrity changed')
  await expect(subject.verify(entry)).rejects.toThrow('integrity changed')
  expect(library.sha256File).toHaveBeenCalledTimes(3)
})

it('rejects an incorrect registered size and a changed expected digest', async () => {
  const entry = await model(); const subject = new VerifiedModels()
  await subject.verify(entry)
  await expect(subject.verify({ ...entry, size: entry.size + 1 })).rejects.toThrow('integrity changed')
  await expect(subject.verify({ ...entry, sha256: '0'.repeat(64) })).rejects.toThrow('integrity changed')
})

it('rejects a file changed while its hash is being read, then permits a clean retry', async () => {
  const entry = await model(); const subject = new VerifiedModels()
  vi.mocked(library.sha256File).mockImplementationOnce(async () => {
    await writeFile(entry.path, 'GGUFtampered')
    return entry.sha256
  })
  await expect(subject.verify(entry)).rejects.toThrow('during integrity verification')
  await writeFile(entry.path, 'GGUFverified')
  await expect(subject.verify(entry)).resolves.toBe(entry)
  expect(library.sha256File).toHaveBeenCalledTimes(2)
})
