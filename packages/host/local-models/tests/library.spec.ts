import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { link, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assertDestinationRoom, defaultRootRecord, digestSource, LocalLibrary, proposedModelsRoot, type Download } from '../src/library.ts'
import { modelCardFacts, modelFilename, repoId } from '../src/catalog.ts'
import { CatalogueCache } from '../src/catalog-cache.ts'
import { ollamaBlobPresent, ollamaModelsDirectory, OllamaLifecycle } from '../src/engines.ts'

const roots: string[] = []
afterEach(async () => {for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })})
async function setup(fetcher: typeof fetch = fetch) {
  const root = await mkdtemp(join(tmpdir(), 'alaira-library-')); roots.push(root)
  const library = new LocalLibrary(join(root, 'data'), join(root, 'models'), fetcher); await library.init()
  return { root, library }
}
function download(contents: string): Download {return { id:'fd8493ab-489a-45b1-9446-37517afc6b3f',repo:'owner/model',revision:'a'.repeat(40),file:'model-Q4_K_M.gguf',sha256:createHash('sha256').update(contents).digest('hex'),size:Buffer.byteLength(contents),status:'queued',receivedBytes:0,totalBytes:Buffer.byteLength(contents) }}
describe('local model storage', () => {
  it('rejects traversal and executable catalogue filenames', () => {
    for (const path of ['../model.gguf','dir/../../model.gguf','C:\\model.gguf','file.exe','/model.gguf','dir/evil:stream.gguf']) expect(() => modelFilename(path)).toThrow()
    expect(() => repoId('../model')).toThrow()
  })
  it('verifies a streamed model before adding it to the library', async () => {
    const row = download('GGUFvalid')
    const { library } = await setup(async () => new Response('GGUFvalid'))
    library.state.downloads.push(row); await library.transfer(row, new AbortController().signal)
    expect(row.status).toBe('completed'); expect(library.state.library).toHaveLength(1)
    expect(await readFile(library.state.library[0]!.path, 'utf8')).toBe('GGUFvalid')
  })
  it('keeps a corrupt transfer out of the selectable library', async () => {
    const row = download('GGUFvalid'); const { library } = await setup(async () => new Response('GGUFwrong'))
    await expect(library.transfer(row,new AbortController().signal)).rejects.toThrow('integrity'); expect(library.state.library).toHaveLength(0)
  })
  it('resumes only when the server acknowledges the exact range', async () => {
    const row = download('GGUFvalid'); let range = ''
    const { library } = await setup(async (_url, init) => {range = String((init?.headers as Record<string,string>).Range); return new Response('Fvalid',{ status:206,headers:{ 'content-range':'bytes 3-8/9' } })})
    await writeFile(await library.ownedPath(`${row.id}.part`),'GGU'); await library.transfer(row,new AbortController().signal)
    expect(range).toBe('bytes=3-'); expect(row.status).toBe('completed')
  })
  it('restarts with an explanation when the server or validator rejects the partial', async () => {
    const row=download('GGUFvalid'); let calls=0
    const { library }=await setup(async(_url,init)=>{calls++;const headers=init?.headers as Record<string,string>;if(headers.Range)return new Response('Fvalid',{ status:206,headers:{ 'content-range':'bytes 0-5/9','etag':'"'+'b'.repeat(64)+'"' } });return new Response('GGUFvalid')})
    await writeFile(await library.ownedPath(`${row.id}.part`),'GGU'); await library.transfer(row,new AbortController().signal)
    expect(calls).toBe(2); expect(row.notice).toMatch(/restarted from the beginning/); expect(row.status).toBe('completed'); expect(library.state.library).toHaveLength(1)
  })
  it('restarts when the range is valid but the validator digest differs', async () => {
    const row=download('GGUFvalid'); let calls=0
    const { library }=await setup(async(_url,init)=>{calls++;if((init?.headers as Record<string,string>).Range)return new Response('nope',{ status:206,headers:{ 'content-range':'bytes 3-8/9',etag:`"${'c'.repeat(64)}"` } });return new Response('GGUFvalid')})
    await writeFile(await library.ownedPath(`${row.id}.part`),'GGU'); await library.transfer(row,new AbortController().signal)
    expect(calls).toBe(2); expect(row.notice).toMatch(/resource validator/); expect(await readFile(library.state.library[0]!.path,'utf8')).toBe('GGUFvalid')
  })
  it('explains a restart when the server returns the whole file', async () => {
    const row=download('GGUFvalid'); const { library }=await setup(async()=>new Response('GGUFvalid',{ status:200 }))
    await writeFile(await library.ownedPath(`${row.id}.part`),'GGU'); await library.transfer(row,new AbortController().signal)
    expect(row.notice).toMatch(/did not accept the partial range/); expect(await readFile(library.state.library[0]!.path,'utf8')).toBe('GGUFvalid')
  })
  it('resumes when the echoed validator matches the published digest', async () => {
    const row=download('GGUFvalid'); const { library }=await setup(async()=>new Response('Fvalid',{ status:206,headers:{ 'content-range':'bytes 3-8/9',etag:`"${row.sha256}"` } }))
    await writeFile(await library.ownedPath(`${row.id}.part`),'GGU'); await library.transfer(row,new AbortController().signal)
    expect(row.notice).toBeUndefined(); expect(row.status).toBe('completed')
  })
  it('validates redirect hosts before issuing the redirected request', async () => {
    let calls=0; const { library }=await setup(async()=>{calls++;return new Response(null,{ status:302,headers:{ location:'http://127.0.0.1/private' } })})
    await expect(library.transfer(download('GGUFvalid'),new AbortController().signal)).rejects.toThrow('redirect host'); expect(calls).toBe(1)
  })
  it('aborting does not publish an incomplete model', async () => {
    const { library }=await setup(async()=>new Response('GGUFvalid')); const controller=new AbortController(); controller.abort()
    await expect(library.transfer(download('GGUFvalid'),controller.signal)).rejects.toThrow(); expect(library.state.library).toHaveLength(0)
  })
  it('registers imports as external and never deletes their files', async () => {
    const { root,library }=await setup(); const path=join(root,'external.gguf'); await writeFile(path,'GGUFexternal')
    const row=await library.importFile(path); await expect(library.remove(row.id,true)).rejects.toThrow('never deleted')
    await library.remove(row.id,false); expect(await readFile(path,'utf8')).toBe('GGUFexternal')
  })
  it('migrates verified managed models while preserving the source',async()=>{
    const { root,library }=await setup(async()=>new Response('GGUFvalid')); const row=download('GGUFvalid'); await library.transfer(row,new AbortController().signal)
    const original=library.state.library[0]!.path; await library.setRoot(join(root,'other-drive'),true)
    expect(library.state.library[0]!.path).not.toBe(original); expect(await readFile(original,'utf8')).toBe('GGUFvalid')
    expect(await readFile(library.state.library[0]!.path,'utf8')).toBe('GGUFvalid')
  })
  it('lets a later persist retry recover after a filesystem write failure',async()=>{
    const { root,library }=await setup(); const original=join(root,'data'); const backup=join(root,'data-backup')
    await rename(original,backup);await writeFile(original,'blocked directory');await expect(library.persist()).rejects.toThrow()
    await rm(original);await mkdir(original);await library.persist();expect(JSON.parse(await readFile(join(original,'library.v2.json'),'utf8')).version).toBe(2)
  })
  it('rolls back storage paths and destination files if registry persistence fails during migration',async()=>{
    const { root,library }=await setup(async()=>new Response('GGUFvalid'));await library.transfer(download('GGUFvalid'),new AbortController().signal)
    const original=library.state.library[0]!.path;const previousRoot=library.state.modelsRoot;vi.spyOn(library,'persist').mockRejectedValueOnce(new Error('disk write failed'))
    await expect(library.setRoot(join(root,'migration-target'),true)).rejects.toThrow('disk write failed')
    expect(library.state.modelsRoot).toBe(previousRoot);expect(library.state.library[0]!.path).toBe(original);expect(await readFile(original,'utf8')).toBe('GGUFvalid')
  })
  it('waits for a paused transfer to settle so an immediate resume is not dropped',async()=>{
    let started!:()=>void;const began=new Promise<void>((resolve)=>{started=resolve});let calls=0
    const { library }=await setup(async(_url,init)=>{calls++;if(calls>1)return new Response('GGUFvalid');started();await new Promise((_resolve,reject)=>init?.signal?.addEventListener('abort',()=>reject(new Error('cancelled'))));throw new Error('unreachable')})
    const row=download('GGUFvalid');library.state.downloads.push(row);library.resume(row.id);await began;await library.pause(row.id);expect(row.status).toBe('paused');library.resume(row.id)
    await vi.waitFor(()=>expect(row.status).toBe('completed'));expect(calls).toBe(2)
  })
  it('labels cached catalogue data as offline instead of presenting stale metadata as live',async()=>{
    const { root }=await setup();const cache=new CatalogueCache(join(root,'cache'));await cache.get('models',async()=>({ models:['owner/model'] }))
    const result=await cache.get<{ models:string[] }>('models',async()=>{throw new Error('network unavailable')});expect(result.online).toBe(false);expect(result.cached).toBe(true);expect(result.offlineError).toBe('network unavailable')
  })
  it('refuses to stop an Ollama process it does not own',async()=>{
    const { root }=await setup();const lifecycle=new OllamaLifecycle(()=>root,'http://127.0.0.1:11434');await expect(lifecycle.stop()).rejects.toThrow('not owned')
  })
  it('keeps benchmark measurements tied to their source and does not fabricate a quality ranking',()=>{
    const facts=modelCardFacts({ base_model:'author/base','model-index':[{ name:'base',results:[{ task:{ type:'text-generation' },dataset:{ type:'test-set',revision:'v1' },metrics:[{ type:'accuracy',value:0.75 }] }] }] },'quantizer/model','a'.repeat(40),'2026-10-24')
    expect(facts.publisher).toBe('quantizer');expect(facts.originalAuthors).toEqual(['author']);expect(facts.ranking).toBeNull()
    expect(facts.evaluations[0]).toMatchObject({ task:'text-generation',dataset:'test-set',datasetRevision:'v1',metric:'accuracy',value:0.75,verification:'publisher-reported' })
    expect(facts.evaluations[0]!.sourceURL).toContain('/blob/'+'a'.repeat(40)+'/README.md')
  })
  it('proposes the user-profile model folder and restores that choice when the install registry is gone', async () => {
    expect(proposedModelsRoot({ LOCALAPPDATA:'C:\\Users\\ada\\AppData\\Local' })).toBe(join('C:\\Users\\ada\\AppData\\Local','Alaira','models'))
    expect(defaultRootRecord({ LOCALAPPDATA:'C:\\Users\\ada\\AppData\\Local' })).toBe(join('C:\\Users\\ada\\AppData\\Local','Alaira','models-root.json'))
    const root=await mkdtemp(join(tmpdir(),'alaira-root-')); roots.push(root)
    const record=join(root,'profile','models-root.json')
    const library=new LocalLibrary(join(root,'install','alaira'),join(root,'models'),fetch,record); await library.init()
    const chosen=join(root,'other-drive'); await library.setRoot(chosen,false)
    expect(JSON.parse(await readFile(record,'utf8')).modelsRoot).toBe(library.state.modelsRoot)
    await rm(join(root,'install'),{ recursive:true,force:true })
    const restored=new LocalLibrary(join(root,'install','alaira'),join(root,'ignored'),fetch,record); await restored.init()
    expect(restored.state.modelsRoot).toBe(library.state.modelsRoot)
    expect(digestSource({ external:false,repo:'owner/model',revision:'a'.repeat(40) })).toBe('published')
    expect(digestSource({ external:true,repo:'owner/model',revision:'a'.repeat(40) })).toBe('local')
  })
  it('refuses a nested or undersized migration and keeps a referenced blob', async () => {
    expect(()=>assertDestinationRoom(10,100)).toThrow('free space')
    const { library }=await setup(async()=>new Response('GGUFvalid')); const row=download('GGUFvalid'); await library.transfer(row,new AbortController().signal)
    const original=library.state.library[0]!.path; const previous=library.state.modelsRoot
    await expect(library.setRoot(join(previous,'nested'),true)).rejects.toThrow('outside the current folder')
    expect(library.state.modelsRoot).toBe(previous); expect(await readFile(original,'utf8')).toBe('GGUFvalid')
    const alias=join(previous,'alias.gguf'); await link(original,alias)
    library.state.library.push({ ...library.state.library[0]!,id:'11111111-1111-4111-8111-111111111111',path:alias,name:'alias.gguf' })
    await expect(library.remove(library.state.library[0]!.id,true)).rejects.toThrow('other library references')
    expect(await readFile(original,'utf8')).toBe('GGUFvalid')
  })
  it('uses an existing Ollama directory and skips a blob the engine already stores', async () => {
    expect(ollamaModelsDirectory('C:\\Models',{ OLLAMA_MODELS:'D:\\Ollama\\models' })).toBe('D:\\Ollama\\models')
    expect(ollamaModelsDirectory('C:\\Models',{})).toBe(join('C:\\Models','ollama'))
    expect(ollamaModelsDirectory('C:\\Models',{ OLLAMA_MODELS:'relative\\models' })).toBe(join('C:\\Models','ollama'))
    const digest='a'.repeat(64)
    await expect(ollamaBlobPresent('http://127.0.0.1:11434',digest,async()=>new Response(null,{ status:200 }))).resolves.toBe(true)
    await expect(ollamaBlobPresent('http://127.0.0.1:11434',digest,async()=>new Response(null,{ status:404 }))).resolves.toBe(false)
    await expect(ollamaBlobPresent('http://127.0.0.1:11434',digest,async()=>new Response(null,{ status:405 }))).resolves.toBeUndefined()
  })
  it('reports free space for an absolute folder without creating a missing leaf', async () => {
    const { root,library }=await setup()
    await expect(library.volumeFreeBytes('relative\\models')).rejects.toThrow('absolute')
    await expect(library.volumeFreeBytes(join(root,'missing','models'))).resolves.toBeGreaterThan(0)
  })
})
