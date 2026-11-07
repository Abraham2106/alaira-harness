/** Optional local engines share lifecycle operations while retaining their own native implementations. */
import type { ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { LlmError, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import type { LocalEngineScheduler, EnginePriority } from './engine-scheduler.ts'

/** Provider-qualified native alias; selection persistence belongs to the existing Session controller. */
export interface EngineSelection { provider:string;model:string }

/** Native or owner-observed state; unknown never means successfully unloaded. */
export interface EngineState {
  state: 'unloaded' | 'loading' | 'ready' | 'sleeping' | 'unloading' | 'error' | 'unknown'
  error?: string
  /** Driver API observations remain distinct from direct native readback and owner inventory. */
  source?: 'native' | 'owner' | 'driver' | 'unavailable'
}

/** Chat lifecycle port shared by every local implementation. */
export interface ChatEngines {
  supports(provider: string): boolean
  state(selected: EngineSelection): Promise<EngineState>
  load(selected: EngineSelection, current?: () => boolean, priority?: EnginePriority): Promise<void>
  unload(selected: EngineSelection): Promise<void>
  residents(): Promise<EngineSelection[]>
  matches(left: EngineSelection, right: EngineSelection): boolean
  resize(maximum: number): Promise<void>
  cancelPreparation(selected: EngineSelection): void
  control<T>(action: () => Promise<T>): Promise<T>
}

/** Native operations run under the coordinator's existing generation/control queue. */
export interface LocalEngineDriver {
  provider:string
  model?:ModelDriver
  state(model:string):Promise<EngineState>
  load(model:string):Promise<unknown>
  unload(model?:string):Promise<unknown>
  residents():Promise<readonly string[]>
  /** Optional existing preparation owner that already reserves the shared queue. */
  prepare?(model:string,priority?:EnginePriority):Promise<void>
  cancelPreparation?(model:string):void
  resize?(maximum:number):Promise<void>
  canonicalModel?(model:string):string
}

/** Registered drivers contain engine-specific behavior; the chat coordinator knows only this registry. */
export class LocalEngineRegistry implements ChatEngines {
  private readonly drivers=new Map<string,LocalEngineDriver>()
  constructor(private readonly scheduler:Pick<LocalEngineScheduler,'control'>){}
  /** Register an implementation without starting it.
   * @param driver Native lifecycle operations for one provider.
   * @returns Disposer that removes precisely this registration.
   */
  register(driver:LocalEngineDriver):()=>void{
    if(this.drivers.has(driver.provider))throw new Error(`Duplicate local engine provider: ${driver.provider}`)
    this.drivers.set(driver.provider,driver)
    return ()=>{if(this.drivers.get(driver.provider)===driver)this.drivers.delete(driver.provider)}
  }
  /** Check availability of a driver without probing the engine.
   * @param provider Selected provider identity.
   * @returns Whether this provider has a registered driver.
   */
  supports(provider:string):boolean{return this.drivers.has(provider)}
  private driver(provider:string):LocalEngineDriver{const driver=this.drivers.get(provider);if(!driver)throw new Error('The selected local engine is not registered');return driver}
  /** Read native residency without initializing a cold engine.
   * @param selected Chat's current provider/model.
   * @returns Engine-observed residency with provenance and observation completion time.
   */
  async state(selected:EngineSelection):Promise<EngineState&{ observedAt:number }>{
    const native=await this.driver(selected.provider).state(selected.model)
    return { ...native,source:native.source??'driver',observedAt:Date.now() }
  }
  /** Release other app-owned engines before loading the selected model.
   * @param selected Chat's current provider/model.
   * @param current Supersession check, repeated after waiting for the shared queue.
   * @param priority Explicit chat work or automatic background preparation; active native work is not preempted.
   */
  async load(selected:EngineSelection,current:()=>boolean=()=>true,priority:EnginePriority='user'):Promise<void>{
    const driver=this.driver(selected.provider)
    if(!current())return
    if(driver.prepare)await driver.prepare(selected.model,priority)
    else await this.control(async()=>{
      if(!current())return
      await this.unloadAll(selected.provider)
      await driver.load(selected.model)
    },priority)
    if(!current())return
    const native=await this.state(selected)
    if(!current())return
    if(native.state!=='ready'&&native.state!=='sleeping')throw new Error(native.error??'The engine did not confirm model loading')
  }
  /** Unload one selected model and wait for the native confirmation.
   * @param selected Chat's current provider/model.
   */
  async unload(selected:EngineSelection):Promise<void>{
    await this.driver(selected.provider).unload(selected.model)
    const native=await this.state(selected)
    if(native.state!=='unloaded')throw new Error(native.error??'The engine did not confirm model release')
  }
  /** Release app-owned handles, preserving unrelated external instances.
   * @param except Provider to retain; omission releases every registered driver's owned handles.
   */
  async unloadAll(except?:string):Promise<void>{
    for(const driver of this.drivers.values())if(driver.provider!==except){
      const residents=await driver.residents()
      await driver.unload()
      for(const model of residents){
        const native=await driver.state(model)
        if(native.state!=='unloaded')throw new Error(native.error??'The previous engine did not confirm model release')
      }
    }
  }
  /** Read native inventory; does not install or start engines.
   * @returns Provider-qualified resident model identities.
   */
  async residents():Promise<EngineSelection[]>{
    const result:EngineSelection[]=[]
    for(const driver of this.drivers.values())
      for(const model of await driver.residents()) result.push({ provider:driver.provider,model })
    return result
  }

  /** Compare model aliases using engine-owned identity rules.
   * @param left Chat selection.
   * @param right Observed resident.
   * @returns Whether both refer to the same native model.
   */
  matches(left:EngineSelection,right:EngineSelection):boolean{
    if(left.provider!==right.provider)return false
    const driver=this.driver(left.provider)
    const canonical=(model:string)=>driver.canonicalModel?driver.canonicalModel(model):model
    return canonical(left.model)===canonical(right.model)
  }
  /** Apply the global ceiling; engines may retain a lower native capacity.
   * @param maximum Validated user-selected resident limit.
   */
  async resize(maximum:number):Promise<void>{for(const driver of this.drivers.values())await driver.resize?.(maximum)}
  /** Cancel background preparation without cancelling active generation.
   * @param selected Explicitly unloaded chat selection.
   */
  cancelPreparation(selected:EngineSelection):void{this.driver(selected.provider).cancelPreparation?.(selected.model)}
  /** Serialize controls with native generation.
   * @param action Existing native operation.
   * @param priority Queue class; explicit controls default to user work.
   * @returns Its original result after acquiring the queue.
   */
  control<T>(action:()=>Promise<T>,priority:EnginePriority='user'):Promise<T>{return this.scheduler.control(action,priority)}
  /** Discover model metadata without loading weights.
   * @param provider Registered route with a published model protocol.
   * @returns Adapter catalog; unpublished bridges fail explicitly.
   */
  list(provider:string){return this.model(provider).listModels(provider)}
  private model(provider:string):ModelDriver{
    const model=this.driver(provider).model
    if(!model)throw new LlmError('This engine has not published the common model protocol yet','UNSUPPORTED_OPTION')
    return model
  }
  /** Preserve the model protocol and its executor-side admission.
   * @param request Existing Harness request, with chat identity and cancellation.
   * @returns Original output; unknown/unloaded native state cannot generate.
   */
  async *generate(request:GenerateOptions):AsyncIterable<StreamChunk>{
    const model=this.model(request.provider),native=await this.state(request)
    if(native.state!=='ready'&&native.state!=='sleeping')throw new LlmError('Load the model before generation','INVALID_REQUEST')
    yield* model.stream(request)
  }
}
