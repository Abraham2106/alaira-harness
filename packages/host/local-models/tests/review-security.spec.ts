/** Independent regression checks for data preservation and bounded remote metadata. */
import { afterEach, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalLibrary } from '../src/library.ts'
import { onlineJson } from '../src/catalog.ts'

const roots: string[] = []
afterEach(async () => { vi.unstubAllGlobals(); for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

it('preserves a managed model and its reference when deletion cannot persist', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-review-')); roots.push(root)
  const library = new LocalLibrary(join(root, 'data'), join(root, 'models'), async () => new Response('GGUFvalid'))
  await library.init()
  await library.transfer({ id: 'fd8493ab-489a-45b1-9446-37517afc6b3f', repo: 'owner/model', revision: 'a'.repeat(40), file: 'model.gguf', sha256: createHash('sha256').update('GGUFvalid').digest('hex'), size: 9, status: 'queued', receivedBytes: 0, totalBytes: 9 }, new AbortController().signal)
  const entry = library.state.library[0]!
  vi.spyOn(library, 'persist').mockRejectedValueOnce(new Error('simulated registry write failure'))
  await expect(library.remove(entry.id, true)).rejects.toThrow('registry write failure')
  expect(await readFile(entry.path, 'utf8')).toBe('GGUFvalid')
  expect(library.state.library.some(row => row.id === entry.id)).toBe(true)
})

it('cancels an oversized catalogue response before consuming its complete body', async () => {
  let chunks = 0
  let cancelled = false
  const body = new ReadableStream<Uint8Array>({
    pull(controller) { if (++chunks > 20) controller.close(); else controller.enqueue(new Uint8Array(1024 * 1024).fill(65)) },
    cancel() { cancelled = true },
  })
  vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))
  await expect(onlineJson('https://huggingface.co/api/models')).rejects.toThrow('size limit')
  expect(cancelled).toBe(true)
  expect(chunks).toBeLessThan(20)
})

it('does not start a transfer while another storage transaction owns the model directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-review-lock-')); roots.push(root)
  const library = new LocalLibrary(join(root, 'data'), join(root, 'models'), async () => new Response('GGUFvalid'))
  await library.init()
  library.state.downloads.push({ id: 'fd8493ab-489a-45b1-9446-37517afc6b3f', repo: 'owner/model', revision: 'a'.repeat(40), file: 'model.gguf', sha256: createHash('sha256').update('GGUFvalid').digest('hex'), size: 9, status: 'paused', receivedBytes: 0, totalBytes: 9 })
  const source = join(root, 'external.gguf'); await writeFile(source, 'GGUFvalid')
  const transaction = library.importFile(source)
  try { expect(() => library.resume(library.state.downloads[0]!.id)).toThrow(/storage transaction/) }
  finally { await transaction; await library.close() }
})
