import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { ModelProfileFactory, planModelProfile, type FactoryPolicy } from '../src/model-factory.ts'
import { VerifiedModels } from '../src/model-verification.ts'
import type { LibraryEntry } from '../src/library.ts'

const model:LibraryEntry={ id:'model',name:'test',path:'unused.gguf',sha256:'a'.repeat(64),size:4,format:'GGUF',engine:'gguf',external:true }
const policy:FactoryPolicy={ contextWindow:65536,maxTokens:8192,minimumContext:16384,memoryReserveMiB:512,kvMemoryFraction:0.5,device:'NVIDIA GeForce RTX 2050' }
const hardware={ ramTotalBytes:16*1024**3,ramAvailableBytes:8*1024**3,gpus:[{ name:'AMD Radeon',vramBytes:8*1024**3 },{ name:policy.device,vramBytes:4*1024**3 }] }
const info={ architecture:'gemma4',quantization:'Q4_K_M',context:65536,embeddedTemplate:true,layers:42,heads:2,key:512,value:512,window:512,sliding:Array.from({ length:42 },(_,i)=>i%6!==5),keySwa:256,valueSwa:undefined }
const roots:string[]=[]
afterEach(async()=>{for(const root of roots.splice(0))await rm(root,{ recursive:true,force:true })})

it('pins the RTX 2050 even when the integrated GPU reports more memory',()=>{
  const profile=planModelProfile(model,info,hardware,policy,'b11870')
  expect(profile.device).toBe(policy.device)
  expect(profile.hardware.gpuVramBytes).toBe(4*1024**3)
  expect(planModelProfile(model,info,hardware,{ ...policy,device:'auto' },'b11870').device).toBe(policy.device)
  expect(()=>planModelProfile(model,info,{ ...hardware,gpus:[hardware.gpus[0]!] },policy,'b11870')).toThrow('GPU is unavailable')
})

it('adapts the context to memory using SWA metadata without requiring a redundant value width',()=>{
  const profile=planModelProfile(model,info,{ ...hardware,ramAvailableBytes:1024**3 },policy,'b11870')
  expect(profile.kvEstimateBytes).toBeGreaterThan(0)
  expect(profile.contextWindow).toBeLessThan(65536)
  expect(profile.contextWindow).toBeGreaterThanOrEqual(16384)
  expect(profile.memoryAssessment).toBe('advisory')
  expect(profile.cacheType).toBe('q8_0')
})

it('bounds context and output by the model and chooses F16 for unsupported Q8 head widths',()=>{
  const profile=planModelProfile(model,{ ...info,context:2048,layers:5,key:8,value:8,sliding:undefined },hardware,policy,'b11870')
  expect(profile.contextWindow).toBe(2048)
  expect(profile.maxTokens).toBe(512)
  expect(profile.cacheType).toBe('f16')
})

it('does not invent a memory verdict when architecture dimensions are absent',()=>{
  const profile=planModelProfile(model,{ ...info,key:undefined },hardware,policy,'b11870')
  expect(profile.kvEstimateBytes).toBeNull()
  expect(profile.memoryAssessment).toBe('advisory')
  expect(profile.toolCalling).toBe('unverified')
})

it('invalidates the profile identity when model bytes or native engine version change',()=>{
  const original=planModelProfile(model,info,hardware,policy,'b11870')
  expect(planModelProfile(model,info,hardware,policy,'b11871').fingerprint).not.toBe(original.fingerprint)
  expect(planModelProfile({ ...model,sha256:'b'.repeat(64) },info,hardware,policy,'b11870').fingerprint).not.toBe(original.fingerprint)
})

it('publishes validation atomically and preserves a damaged registry for recovery',async()=>{
  const root=await mkdtemp(join(tmpdir(),'alaira-factory-'));roots.push(root)
  const factory=new ModelProfileFactory(root,policy,new VerifiedModels(),async()=>hardware)
  const profile=planModelProfile(model,info,hardware,policy,'b11870')
  await factory.confirmed(profile,123)
  const path=join(root,'model-profiles.v1.json')
  expect(JSON.parse(await readFile(path,'utf8')).profiles[0].inference).toBe('passed')
  factory.applied(profile);const current=factory.current(model.id)!;current.device='changed'
  expect(factory.current(model.id)?.device).toBe(policy.device)
  factory.failed(model.id);expect(factory.current(model.id)).toBeUndefined()
  await writeFile(path,'{"version":999,"profiles":[]}')
  await expect(factory.confirmed(profile,123)).rejects.toThrow('preserve it')
  expect(await readFile(path,'utf8')).toBe('{"version":999,"profiles":[]}')
})

it('rejects invalid configuration before touching a model',()=>{
  expect(()=>new ModelProfileFactory('unused',{ ...policy,minimumContext:1 },new VerifiedModels(),async()=>hardware)).toThrow('Invalid model factory policy')
})
