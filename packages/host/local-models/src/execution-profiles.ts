/** Portable execution records and private per-chat reproducibility checks. No prompts or paths. */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ToolSchema } from '@deepseek-ai/dsh-llm'
import { object } from './catalog.ts'
import { parseModelDefinition, type ModelDefinition } from './model-definitions.ts'

/** Exact generation defaults observed immediately before the provider request. */
export interface ExecutionParameters {
  maxTokens: number
  temperature: number
  seed?: number
  topP: number
  thinking: boolean
}
/** Export-safe profile; all included model sources are immutable catalogue references. */
export interface ExecutionProfile {
  version: 1
  id: string
  createdAt: string
  definition: ModelDefinition
  engine: { id: 'llamacpp' | 'ollama'; version: string; device: string }
  contextWindow?: number
  shards: string[]
  tools: { names: string[]; schemaSha256: string }
}

/** Hash only schema inputs; the digest contains no tool descriptions or file contents.
 * @param tools Actual tool schemas sent to the provider, absent means an empty tool list.
 * @returns Ordered names and SHA-256 over the complete ordered schema list.
 */
export function toolManifest(tools:readonly ToolSchema[]|undefined):ExecutionProfile['tools']{
  return { names:(tools??[]).map(tool=>tool.name),schemaSha256:createHash('sha256').update(JSON.stringify(tools??[])).digest('hex') }
}
function only(value:unknown,keys:string[]):Record<string,unknown>{const row=object(value);if(Object.keys(row).some(key=>!keys.includes(key)))throw new Error('Unsupported execution profile field');return row}
function digest(value:unknown):value is string{return typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)}

/** Validate imports and durable records against an explicit allowlist.
 * @param value Untrusted JSON, never spread into an engine request.
 * @returns A fresh portable execution profile without private identifiers or paths.
 */
export function parseExecutionProfile(value:unknown):ExecutionProfile{
  const row=only(value,['version','id','createdAt','definition','engine','shards','tools','contextWindow'])
  if(row.version!==1||typeof row.id!=='string'||!/^[a-f0-9-]{36}$/.test(row.id)||typeof row.createdAt!=='string'||!/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(row.createdAt)||!Number.isFinite(Date.parse(row.createdAt)))throw new Error('Invalid execution profile identity or version')
  const definition=parseModelDefinition(row.definition)
  const engine=only(row.engine,['id','version','device'])
  if((engine.id!=='llamacpp'&&engine.id!=='ollama')||typeof engine.version!=='string'||!/^[-\w.+]{1,100}$/.test(engine.version)||typeof engine.device!=='string'||!engine.device||engine.device.length>200||/[\\/:\u0000-\u001f]/.test(engine.device))throw new Error('Invalid portable engine settings')
  if(definition.variants.length!==1)throw new Error('An execution profile must identify one variant')
  const variant=definition.variants[0]
  if(!variant)throw new Error('An execution profile must identify one variant')
  const defaults=variant.defaults
  if(defaults.generation.maxTokens===undefined||defaults.generation.temperature===undefined||defaults.generation.topP===undefined)throw new Error('Execution profiles require concrete generation settings')
  if(!Array.isArray(row.shards)||row.shards.length>1024||!row.shards.every(digest))throw new Error('Invalid profile shard digests')
  if(engine.id==='llamacpp'){
    if(variant.format!=='gguf'||!variant.engines.includes('llamacpp')||defaults.load.contextWindow===undefined||defaults.load.cacheType===undefined||defaults.generation.thinking===undefined||!row.shards.length||row.shards[0]!==variant.sha256||row.contextWindow!==undefined)throw new Error('Invalid llama.cpp execution profile')
  }else if(variant.format!=='ollama-manifest'||row.shards.length||typeof row.contextWindow!=='number'||!Number.isInteger(row.contextWindow)||row.contextWindow<512||row.contextWindow>131072||defaults.generation.maxTokens>=row.contextWindow)throw new Error('Invalid native Ollama execution profile')
  const tools=only(row.tools,['names','schemaSha256'])
  if(!Array.isArray(tools.names)||tools.names.length>512||!tools.names.every((name:unknown)=>typeof name==='string'&&/^[\w.-]{1,200}$/.test(name))||!digest(tools.schemaSha256))throw new Error('Invalid portable tool manifest')
  const result:ExecutionProfile={ version:1,id:row.id,createdAt:row.createdAt,definition,engine:{ id:engine.id,version:engine.version,device:engine.device },...(engine.id==='ollama'?{ contextWindow:row.contextWindow as number }:{}),shards:[...row.shards],tools:{ names:[...tools.names],schemaSha256:tools.schemaSha256 } }
  if(Buffer.byteLength(JSON.stringify(result,null,2))>16384)throw new Error('Execution profile exceeds the portable 16 KiB limit')
  return result
}

/** Atomic store; profile writes and binding changes run under the existing model control queue. */
export class ExecutionProfiles {
  private profiles:ExecutionProfile[]=[]
  private bindings:Record<string,string>={}
  readonly ready:Promise<void>
  constructor(private readonly path:string){this.ready=this.init()}
  private async init():Promise<void>{
    let raw:string
    try{raw=await readFile(this.path,'utf8')}catch(error){if(error&&typeof error==='object'&&'code'in error&&error.code==='ENOENT')return;throw error}
    const stored=only(JSON.parse(raw),['version','profiles','bindings'])
    if(stored.version!==1||!Array.isArray(stored.profiles)||stored.profiles.length>256)throw new Error('Invalid execution profiles registry; preserve it for recovery')
    const profiles=stored.profiles.map(parseExecutionProfile),bindings=object(stored.bindings)
    if(new Set(profiles.map(profile=>profile.id)).size!==profiles.length||Object.keys(bindings).length>1024)throw new Error('Invalid execution profile registry identities')
    for(const [key,value]of Object.entries(bindings))if(!/^[\w-]{1,200}$/.test(key)||typeof value!=='string'||!profiles.some(profile=>profile.id===value))throw new Error('Invalid private profile binding')
    this.profiles=profiles
    this.bindings=Object.fromEntries(Object.entries(bindings).map(([key,value])=>[key,String(value)]))
  }
  /** Export defensive profile copies; private chat bindings are excluded. */
  list():ExecutionProfile[]{return structuredClone(this.profiles)}
  /** Resolve an explicit saved identity or fail without changing the engine.
   * @param id Saved profile identity.
   * @returns A defensive portable profile.
   */
  get(id:string):ExecutionProfile{const profile=this.profiles.find(row=>row.id===id);if(!profile)throw new Error('Unknown execution profile');return structuredClone(profile)}
  /** Read an optional private chat binding without changing it.
   * @param sessionId Existing chat identity.
   * @returns Saved profile identity, or null when the chat has no reproducibility constraint.
   */
  binding(sessionId:string):string|null{return Object.hasOwn(this.bindings,sessionId)?this.bindings[sessionId]??null:null}
  private async publish(profiles:ExecutionProfile[],bindings:Record<string,string>):Promise<void>{
    await mkdir(dirname(this.path),{ recursive:true })
    const temporary=`${this.path}.${randomUUID()}.tmp`
    try{await writeFile(temporary,JSON.stringify({ version:1,profiles,bindings },null,2),{ flag:'wx',mode:0o600 });await rename(temporary,this.path)}finally{await rm(temporary,{ force:true })}
    this.profiles=profiles;this.bindings=bindings
  }
  /** Import or replace an export-safe profile without loading a model.
   * @param value Untrusted portable JSON.
   * @returns Saved profile; identical imports are idempotent, conflicting identities are rejected.
   */
  async save(value:unknown):Promise<ExecutionProfile>{
    await this.ready;const profile=parseExecutionProfile(value),previous=this.profiles.find(row=>row.id===profile.id)
    if(previous){if(JSON.stringify(previous)!==JSON.stringify(profile))throw new Error('Profile identity already contains different settings');return structuredClone(previous)}
    if(this.profiles.length>=256)throw new Error('Execution profile limit reached')
    await this.publish([...this.profiles,profile],this.bindings);return structuredClone(profile)
  }
  /** Activate or remove a private check after explicit restoration or detachment.
   * @param sessionId Chat identity, excluded from exports.
   * @param id Saved profile identity, or null to detach without changing model defaults.
   */
  async bind(sessionId:string,id:string|null):Promise<void>{
    await this.ready;if(!/^[\w-]{1,200}$/.test(sessionId))throw new Error('Invalid profile chat identity')
    const bindings={ ...this.bindings }
    let nextBindings: Record<string, string>
    if(id===null){
      const { [sessionId]: _removed, ...rest }=bindings
      nextBindings=rest
    }else{
      this.get(id)
      nextBindings={ ...bindings, [sessionId]: id }
    }
    if(Object.keys(nextBindings).length>1024)throw new Error('Profile chat binding limit reached')
    await this.publish(this.profiles,nextBindings)
  }
}
