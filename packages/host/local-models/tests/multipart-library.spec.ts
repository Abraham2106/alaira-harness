/** Multipart downloads publish one model only after every native-named shard is verified. */
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { LocalLibrary, modelFiles, type Download } from '../src/library.ts'
const roots:string[]=[]
afterEach(async()=>{vi.unstubAllGlobals();for(const root of roots.splice(0))await rm(root,{ recursive:true,force:true })})
const payloads=['GGUFfirst-shard','GGUFsecond-shard']
function job():Download {
  const parts=payloads.map((value,index)=>({ file:`Q4/model-${String(index+1).padStart(5,'0')}-of-00002.gguf`,size:value.length,sha256:createHash('sha256').update(value).digest('hex') }))
  return { id:randomUUID(),repo:'owner/model',revision:'a'.repeat(40),file:parts[0]!.file,sha256:parts[0]!.sha256,size:parts.reduce((sum,part)=>sum+part.size,0),parts,status:'queued',receivedBytes:0,totalBytes:parts.reduce((sum,part)=>sum+part.size,0) }
}
async function setup(reply:(url:string)=>Promise<Response>){const root=await mkdtemp(join(tmpdir(),'alaira-shards-'));roots.push(root);const subject=new LocalLibrary(join(root,'data'),join(root,'models'),async input=>reply(String(input)));await subject.init();return { root,subject }}

it('keeps a failed set unselectable, resumes verified members without downloading again and survives restart',async()=>{
  const row=job();const requests:string[]=[];let fail=true
  const { root,subject }=await setup(async (url)=>{requests.push(url);if(url.endsWith('00002-of-00002.gguf')&&fail)throw new Error('Network interrupted');return new Response(payloads[url.endsWith('00001-of-00002.gguf')?0:1])})
  subject.state.downloads.push(row)
  await expect(subject.transfer(row,new AbortController().signal)).rejects.toThrow('interrupted')
  expect(subject.state.library).toHaveLength(0)
  fail=false;await subject.transfer(row,new AbortController().signal)
  expect(requests.filter(url=>url.endsWith('00001-of-00002.gguf'))).toHaveLength(1)
  expect(subject.state.library).toHaveLength(1)
  const entry=subject.state.library[0]!
  expect(modelFiles(entry)).toHaveLength(2)
  expect(await readFile(entry.path,'utf8')).toBe(payloads[0])
  expect(row.receivedBytes).toBe(row.size)
  const restored=new LocalLibrary(join(root,'data'),join(root,'ignored'));await restored.init()
  expect(restored.state.library[0]?.parts).toEqual(row.parts)
  const destination=join(root,'migrated');await restored.setRoot(destination,true)
  for(const member of modelFiles(restored.state.library[0]!))expect(await readFile(member.path,'utf8')).toMatch(/^GGUF/)
  await restored.remove(entry.id,true)
  expect(restored.state.library).toHaveLength(0)
  for(const member of modelFiles(entry))expect(await readFile(member.path,'utf8')).toMatch(/^GGUF/)
  await subject.close();await restored.close()
})

it('does not publish a shard set with a corrupt final member',async()=>{
  const row=job();const { subject }=await setup(async url=>new Response(url.endsWith('00001-of-00002.gguf')?payloads[0]:'GGUFcorrupt-data'))
  await expect(subject.transfer(row,new AbortController().signal)).rejects.toThrow('integrity')
  expect(subject.state.library).toEqual([])
})

it('refuses an incomplete catalogue before requesting any model bytes',async()=>{
  const row=job();const fetchBytes=vi.fn(async()=>new Response('unused'))
  const { root }=await setup(async()=>new Response('unused'))
  const subject=new LocalLibrary(join(root,'another-data'),join(root,'another-models'),fetchBytes);await subject.init()
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ sha:'a'.repeat(40),siblings:[{ rfilename:row.file,lfs:{ sha256:row.sha256,size:row.parts![0]!.size } }] })))
  await expect(subject.enqueue(row.repo,row.revision,row.file)).rejects.toThrow('Incomplete')
  expect(fetchBytes).not.toHaveBeenCalled()
  expect(await readdir(subject.state.modelsRoot)).toEqual([])
  await subject.close()
})

it('publishes v2 without changing a previous v1 registry and never falls back from malformed v2',async()=>{
  const root=await mkdtemp(join(tmpdir(),'alaira-shards-upgrade-'));roots.push(root)
  const data=join(root,'data');const models=join(root,'models');await mkdir(data);await mkdir(models)
  const original=JSON.stringify({ version:1,modelsRoot:models,library:[],downloads:[] })
  await writeFile(join(data,'library.v1.json'),original)
  const subject=new LocalLibrary(data,models);await subject.init();await subject.persist()
  expect(await readFile(join(data,'library.v1.json'),'utf8')).toBe(original)
  expect(JSON.parse(await readFile(join(data,'library.v2.json'),'utf8')).version).toBe(2)
  await writeFile(join(data,'library.v2.json'),JSON.stringify({ version:999 }))
  await expect(new LocalLibrary(data,models).init()).rejects.toThrow('Invalid model library')
  expect(await readFile(join(data,'library.v1.json'),'utf8')).toBe(original)
  await subject.close()
})
