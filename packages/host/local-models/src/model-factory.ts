/** Build local execution profiles from GGUF metadata; validation belongs to the actual native run. */
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gguf, GGMLFileQuantizationType } from '@huggingface/gguf'
import type { LibraryEntry } from './library.ts'
import { modelFiles } from './library.ts'
import { object } from './catalog.ts'
import type { VerifiedModels } from './model-verification.ts'
import type { LlamaCppPool } from './llama-pool.ts'
import type { LlamaCppEndpoint, LlamaCppModel } from './llama-engine.ts'
import { probeLocalChat } from './llama-adapter.ts'
import type { ModelDefinitions, ModelDefaults } from './model-definitions.ts'

/** Explicit deployment bounds; the factory never enlarges the configured context or output ceiling. */
export interface FactoryPolicy {
  contextWindow: number
  maxTokens: number
  minimumContext: number
  memoryReserveMiB: number
  kvMemoryFraction: number
  device: string
}
/** Hardware inventory stays inside the Host and is never sent to a model catalogue. */
export interface FactoryHardware {
  ramTotalBytes: number
  ramAvailableBytes: number
  gpus: { name: string; vramBytes: number }[]
}
/** Serializable profile contains no prompt, credential, or executable repository code. */
export interface ModelProfile {
  fingerprint: string
  modelId: string
  modelSha256: string
  engine: 'llamacpp'
  engineVersion: string
  architecture: string
  quantization: string
  declaredContext: number | null
  contextWindow: number
  maxTokens: number
  cacheType: 'q8_0' | 'f16'
  device: string
  chatTemplate: 'embedded' | 'runtime-default'
  toolCalling: 'unverified'
  kvEstimateBytes: number | null
  memoryAssessment: 'advisory'
  warnings: string[]
  hardware: { ramTotalBytes: number; gpuVramBytes: number | null }
  generation?: ModelDefaults['generation']
  requested?: ModelDefaults
}
interface MetadataInfo {
  architecture: string
  quantization: string
  context: number | undefined
  embeddedTemplate: boolean
  layers: number | undefined
  heads: number | undefined
  key: number | undefined
  value: number | undefined
  window: number | undefined
  sliding: boolean[] | undefined
  keySwa: number | undefined
  valueSwa: number | undefined
}
/** Validation is tied to both the exact model bytes and the installed runtime version. */
export interface ValidatedProfile { profile:ModelProfile;validatedAt:string;loadMs:number;inference:'passed' }

function integer(value:unknown):number|undefined { const number=typeof value==='bigint'?Number(value):value;return typeof number==='number'&&Number.isSafeInteger(number)&&number>0?number:undefined }
function fingerprint(profile:Omit<ModelProfile,'fingerprint'>):string {return createHash('sha256').update(JSON.stringify(profile)).digest('hex')}

/** Derive context and KV precision from verified metadata and available memory.
 * @param model Library record; every part is verified by the factory before this planner runs.
 * @param info Parsed GGUF execution facts.
 * @param hardware Current private inventory.
 * @param policy Configured bounds and the pinned GPU name.
 * @param version Installed native runtime version.
 * @param defaults Validated model-specific settings; omission uses deployment policy and automatic cache precision.
 * @returns A candidate profile; it is not validated until native loading and inference succeed.
 */
export function planModelProfile(
  model: LibraryEntry,
  info: MetadataInfo,
  hardware: FactoryHardware,
  policy: FactoryPolicy,
  version: string,
  defaults?: ModelDefaults,
): ModelProfile {
  const gpu=policy.device==='auto'?hardware.gpus.find(row=>/nvidia/i.test(row.name)):hardware.gpus.find(row=>row.name===policy.device)
  if(policy.device!=='auto'&&!gpu)throw new Error(`The configured GPU is unavailable: ${policy.device}`)
  const aligned =
    info.key !== undefined && info.value !== undefined && info.key % 32 === 0 && info.value % 32 === 0 &&
    (!info.keySwa || info.keySwa % 32 === 0) && (!info.valueSwa || info.valueSwa % 32 === 0)
  if(defaults?.load.cacheType==='q8_0'&&!aligned)throw new Error('This model metadata cannot establish support for the requested Q8 cache; choose F16 or automatic precision')
  const cacheType=defaults?.load.cacheType??(aligned?'q8_0':'f16')
  const warnings:string[]=[]
  const ceiling=Math.min(policy.contextWindow,info.context??policy.contextWindow,defaults?.load.contextWindow??policy.contextWindow)
  if(ceiling<512)throw new Error('This model declares too little context for the local chat bridge')
  const minimum=Math.min(policy.minimumContext,ceiling)
  let contextWindow=ceiling
  const reserve=policy.memoryReserveMiB*1024**2
  const usable=Math.max(0,Math.min(hardware.ramAvailableBytes,gpu?.vramBytes??hardware.ramAvailableBytes)-reserve)*policy.kvMemoryFraction
  const estimate=(context:number):number|null=>{
    if(!info.layers||!info.heads||!info.key||!info.value)return null
    if(info.sliding&&info.sliding.length!==info.layers)return null
    let total=0
    for(let layer=0;layer<info.layers;layer++){
      const sliding=info.sliding?.[layer]===true
      if(sliding&&(!info.window||info.keySwa===undefined))return null
      const slidingWindow=info.window
      const keyWidth=sliding?info.keySwa:info.key
      const tokens=sliding ? (slidingWindow===undefined ? undefined : Math.min(context,slidingWindow)) : context
      if(tokens===undefined)return null
      if(keyWidth===undefined)return null
      total+=info.heads*(keyWidth+(sliding?(info.valueSwa??info.value):info.value))*tokens*(cacheType==='q8_0'?34/32:2)
    }
    return Math.ceil(total)
  }
  while(contextWindow>minimum&&(estimate(contextWindow)??0)>usable)contextWindow=Math.max(minimum,Math.floor(contextWindow/2/512)*512)
  if(contextWindow<ceiling)warnings.push('Context reduced for the current memory budget; native GPU fitting remains authoritative.')
  if((estimate(contextWindow)??0)>usable)warnings.push('The advisory memory budget is tight; native loading must confirm whether this profile fits.')
  if(!info.embeddedTemplate)warnings.push('No embedded chat template was found; the native runtime must validate its default template.')
  if(info.context&&info.context<policy.minimumContext)warnings.push('This model context is below the deployment target for Harness instructions and tools.')
  const base:Omit<ModelProfile,'fingerprint'>={ modelId:model.id,modelSha256:model.sha256,engine:'llamacpp',engineVersion:version,architecture:info.architecture,quantization:info.quantization,declaredContext:info.context??null,contextWindow,maxTokens:Math.min(policy.maxTokens,Math.max(16,Math.floor(contextWindow/4))),cacheType,device:gpu?.name??policy.device,chatTemplate:info.embeddedTemplate?'embedded':'runtime-default',toolCalling:'unverified',kvEstimateBytes:estimate(contextWindow),memoryAssessment:'advisory',warnings,hardware:{ ramTotalBytes:hardware.ramTotalBytes,gpuVramBytes:gpu?.vramBytes??null } }
  if (defaults) {
    base.requested = structuredClone(defaults)
    base.generation = structuredClone(defaults.generation)
    base.maxTokens = Math.min(base.maxTokens, defaults.generation.maxTokens ?? base.maxTokens)
  }
  return { ...base,fingerprint:fingerprint(base) }
}

/** Own metadata caching, checksummed preparation and durable evidence of native validation. */
export class ModelProfileFactory {
  private readonly metadata=new Map<string,{ identity:string;value:Promise<MetadataInfo> }>()
  private readonly active=new Map<string,ModelProfile>()
  private writes:Promise<void>=Promise.resolve()
  constructor(
    private readonly directory: string,
    private readonly policy: FactoryPolicy,
    private readonly verified: VerifiedModels,
    private readonly inventory: () => Promise<FactoryHardware>,
    private readonly definitions?: ModelDefinitions,
  ) {
    if(!Number.isInteger(policy.contextWindow)||policy.contextWindow<512||policy.contextWindow>65536||!Number.isInteger(policy.maxTokens)||policy.maxTokens<16||policy.maxTokens>=policy.contextWindow||!Number.isInteger(policy.minimumContext)||policy.minimumContext<512||policy.minimumContext>policy.contextWindow||!Number.isInteger(policy.memoryReserveMiB)||policy.memoryReserveMiB<0||policy.kvMemoryFraction<=0||policy.kvMemoryFraction>1||!policy.device)throw new Error('Invalid model factory policy')
  }

  /** Build a candidate after checking every local shard.
   * @param model Registered local model.
   * @param version Installed native runtime version.
   * @returns Candidate execution settings, never a simulated ready state.
   */
  async create(model:LibraryEntry,version:string):Promise<ModelProfile>{
    await this.definitions?.ready
    for(const part of modelFiles(model))await this.verified.verify(part)
    const info=await this.inspect(model)
    return planModelProfile(model,info,await this.inventory(),this.policy,version,this.defaults(model))
  }

  /** Resolve metadata for Harness without loading a native model or hashing a large file.
   * @param model Registered model record.
   * @param resident Whether the caller has confirmed a ready or sleeping native process; defaults to true for existing callers.
   * @returns Effective active settings, or model-declared bounds for a not-yet-loaded model.
   */
  async describe(model:LibraryEntry,resident=true):Promise<{ contextWindow:number;maxTokens:number;generation?:ModelDefaults['generation'] }>{
    await this.definitions?.ready
    const defaults=this.defaults(model)
    const active=this.active.get(model.id)
    if (resident && active?.modelSha256 === model.sha256) return {
      contextWindow: active.contextWindow,
      maxTokens: Math.min(
        this.policy.maxTokens,
        Math.max(16, Math.floor(active.contextWindow / 4)),
        defaults?.generation.maxTokens ?? this.policy.maxTokens,
      ),
      ...(defaults ? { generation: defaults.generation } : {}),
    }
    const info=await this.inspect(model)
    const contextWindow = Math.min(
      this.policy.contextWindow,
      info.context ?? this.policy.contextWindow,
      defaults?.load.contextWindow ?? this.policy.contextWindow,
    )
    return {
      contextWindow,
      maxTokens: Math.min(
        this.policy.maxTokens,
        defaults?.generation.maxTokens ?? this.policy.maxTokens,
        Math.max(16, Math.floor(contextWindow / 4)),
      ),
      ...(defaults ? { generation: defaults.generation } : {}),
    }
  }

  /** Plan a candidate from local GGUF metadata. Does not hash or load weights.
   * @param model Registered model.
   * @param version Installed runtime version, or a placeholder before install.
   * @param defaults Validated draft settings to check before saving; omission resolves the stored definition.
   * @returns The same advisory profile `create` would plan after verification.
   */
  async preview(model:LibraryEntry,version:string,defaults?:ModelDefaults):Promise<ModelProfile>{
    await this.definitions?.ready
    return planModelProfile(model,await this.inspect(model),await this.inventory(),this.policy,version,defaults??this.defaults(model))
  }

  private defaults(model:LibraryEntry):ModelDefaults|undefined {
    const variant=this.definitions?.resolve(model.sha256)
    if(variant&&!variant.engines.includes('llamacpp'))throw new Error('This definition excludes llama.cpp; select a declared engine or update the definition')
    return variant?.defaults
  }

  /** Read the currently applied profile without exposing native server credentials.
   * @param model Registered model identity.
   * @returns A defensive copy, or undefined before preparation.
   */
  current(model:string):ModelProfile|undefined {const value=this.active.get(model);return value?structuredClone(value):undefined}

  /** Keep metadata aligned with the profile applied to a resident model.
   * @param profile Applied native settings.
   */
  applied(profile:ModelProfile):void {this.active.set(profile.modelId,structuredClone(profile))}

  /** Forget application state after a failed native preparation.
   * @param model Model whose candidate did not become usable.
   */
  failed(model:string):void {this.active.delete(model)}

  /** Publish validation only after the caller's native inference probe succeeded.
   * @param profile Actual execution profile.
   * @param loadMs Native preparation time.
   * @returns Fulfillment after atomic evidence publication.
   */
  async confirmed(profile:ModelProfile,loadMs:number):Promise<void>{
    const record:ValidatedProfile={ profile:structuredClone(profile),validatedAt:new Date().toISOString(),loadMs,inference:'passed' }
    const operation=this.writes.catch((error)=>{void error/* The prior caller owns its write failure. */}).then(async()=>{
      await mkdir(this.directory,{ recursive:true })
      const path=join(this.directory,'model-profiles.v1.json');const temporary=`${path}.${randomUUID()}.tmp`
      let previous:unknown;let rows:unknown[]=[]
      try{previous=JSON.parse(await readFile(path,'utf8'))}catch(error){if(!(error&&typeof error==='object'&&'code'in error&&error.code==='ENOENT'))throw error}
      if(previous!==undefined){const stored=object(previous);if(stored.version!==1||!Array.isArray(stored.profiles))throw new Error('Invalid model profile registry; preserve it for recovery');rows=stored.profiles}
      const retained=rows.filter((value)=>{const row=object(value);const candidate=object(row.profile);if(typeof candidate.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(candidate.fingerprint)||row.inference!=='passed'||typeof row.validatedAt!=='string')throw new Error('Invalid validated model profile');return candidate.fingerprint!==profile.fingerprint}).slice(-255)
      try{await writeFile(temporary,JSON.stringify({ version:1,profiles:[...retained,record] },null,2),{ flag:'wx',mode:0o600 });await rename(temporary,path)}finally{await rm(temporary,{ force:true })}
    })
    this.writes=operation;await operation
  }

  private async inspect(model:LibraryEntry):Promise<MetadataInfo>{
    const stat=await lstat(model.path,{ bigint:true });if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Expected a regular GGUF file')
    const identity=[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs,model.sha256].join(':')
    let cached=this.metadata.get(model.id)
    if (!cached || cached.identity !== identity) {
      const value = this.readMetadata(model.path)
      cached = { identity, value }
      this.metadata.set(model.id, cached)
    }
    try{const value=await cached.value;const after=await lstat(model.path,{ bigint:true });if(!after.isFile()||after.isSymbolicLink()||[after.dev,after.ino,after.size,after.mtimeNs,after.ctimeNs,model.sha256].join(':')!==identity)throw new Error('Model changed during metadata inspection; retry after the file stops changing');return value}catch(error){if(this.metadata.get(model.id)===cached)this.metadata.delete(model.id);throw error}
  }
  private async readMetadata(path:string):Promise<MetadataInfo>{
    const parsed=await gguf(path,{ allowLocalFile:true });const metadata=object(parsed.metadata)
    const architecture=metadata['general.architecture'];if(typeof architecture!=='string'||!architecture||architecture.length>128)throw new Error('GGUF does not declare a valid architecture')
    const field=(name:string)=>integer(metadata[`${architecture}.${name}`])
    const heads=field('attention.head_count');const embedding=field('embedding_length')
    const dimension=heads&&embedding?embedding/heads:undefined
    const sliding=metadata[`${architecture}.attention.sliding_window_pattern`]
    const type=metadata['general.file_type'];const quant=typeof type==='number'&&Number.isSafeInteger(type)&&type>=0?type:undefined
    return { architecture,quantization:quant===undefined?'unknown':GGMLFileQuantizationType[quant]??'unknown',context:field('context_length'),embeddedTemplate:typeof metadata['tokenizer.chat_template']==='string'&&metadata['tokenizer.chat_template'].length>0,layers:field('block_count'),heads:field('attention.head_count_kv')??heads,key:field('attention.key_length')??integer(dimension),value:field('attention.value_length')??integer(dimension),window:field('attention.sliding_window'),sliding:Array.isArray(sliding)&&sliding.every(value=>typeof value==='boolean')?sliding:undefined,keySwa:field('attention.key_length_swa'),valueSwa:field('attention.value_length_swa') }
  }
}

/** Apply profiles through the existing pool and validate each new native process once. */
export class ProfiledLlamaRuntime {
  constructor(
    private readonly pool: LlamaCppPool,
    private readonly factory: ModelProfileFactory,
    private readonly models: () => readonly LibraryEntry[],
    private readonly timeoutMs: number,
    private readonly beforeLoad?: () => Promise<void>,
  ) {}

  /** Reuse a ready model or prepare, load and validate the exact GGUF profile.
   * @param model Verified library alias supplied by the adapter.
   * @returns Private endpoint after the profile passed real local inference.
   */
  async startModel(model:LlamaCppModel):Promise<LlamaCppEndpoint>{
    const entry=this.models().find(row=>row.id===model.id);if(!entry)throw new Error('Unknown model for profile preparation')
    const current=await this.pool.modelStatus(model.id)
    const active=this.factory.current(model.id)
    if(active?.modelSha256===entry.sha256&&(current?.residency==='ready'||current?.residency==='sleeping'))return this.pool.startModel({ ...model,profile:active })
    if(active&&active.modelSha256!==entry.sha256)await this.pool.stop(model.id)
    const installed=await this.pool.install()
    const profile=await this.factory.create(entry,installed.version)
    await this.beforeLoad?.()
    const started=performance.now()
    try{
      const endpoint=await this.pool.startModel({ ...model,profile })
      await probeLocalChat(endpoint,AbortSignal.timeout(this.timeoutMs))
      const status=await this.pool.modelStatus(model.id)
      if(!status||status.residency!=='ready')throw new Error('The native model stopped before profile validation completed')
      if(status.offloadedLayers===0&&profile.device!=='auto')throw new Error('The selected GPU could not hold any model layers; free GPU memory and retry Load')
      const { fingerprint:_fingerprint,...base }=profile
      const actualBase = {
        ...base,
        contextWindow: status.contextWindow,
        maxTokens: Math.min(profile.maxTokens, Math.max(16, Math.floor(status.contextWindow / 4))),
        cacheType: status.cacheType ?? profile.cacheType,
        kvEstimateBytes:
          status.cacheType && status.cacheType !== profile.cacheType ? null : profile.kvEstimateBytes,
      }
      const actual:ModelProfile={ ...actualBase,fingerprint:fingerprint(actualBase) }
      await this.factory.confirmed(actual,Math.round(performance.now()-started))
      this.factory.applied(actual)
      return endpoint
    }catch(error){this.factory.failed(model.id);await this.pool.stop(model.id);throw error}
  }
}
