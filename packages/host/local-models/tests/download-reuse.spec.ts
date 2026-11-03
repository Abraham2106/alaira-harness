/** A model already verified in the library must not consume another download. */
import { afterEach, expect, it, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { LocalLibrary } from '../src/library.ts'

const roots: string[] = []
afterEach(async () => { vi.unstubAllGlobals(); for (const root of roots.splice(0)) await rm(root, { recursive:true,force:true }) })
it('reuses existing verified weights after their download history was removed', async () => {
  const root=await mkdtemp(join(tmpdir(),'alaira-reuse-'));roots.push(root)
  const content='GGUFverified';const digest=createHash('sha256').update(content).digest('hex')
  const metadata=vi.fn(async()=>Response.json({ sha:'a'.repeat(40),siblings:[{ rfilename:'model-Q4_K_M.gguf',lfs:{ sha256:digest,size:content.length } }] }))
  vi.stubGlobal('fetch',metadata)
  const transfer=vi.fn(async()=>new Response(content))
  const library=new LocalLibrary(join(root,'data'),join(root,'models'),transfer);await library.init()
  const path=join(root,'model.gguf');await writeFile(path,content);await library.importFile(path)
  const row=await library.enqueue('owner/model','a'.repeat(40),'model-Q4_K_M.gguf')
  expect(row.status).toBe('completed');expect(row.receivedBytes).toBe(content.length)
  expect(transfer).not.toHaveBeenCalled();expect(library.state.library).toHaveLength(1)
  expect((await library.enqueue('owner/model','a'.repeat(40),'model-Q4_K_M.gguf')).id).toBe(row.id)
  await writeFile(path,'GGUFcorrupt!')
  await expect(library.enqueue('owner/model','a'.repeat(40),'model-Q4_K_M.gguf')).rejects.toThrow('changed')
  expect(transfer).not.toHaveBeenCalled();await library.close()
})
