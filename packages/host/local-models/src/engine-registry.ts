/** Optional local engines share lifecycle operations while retaining their own native implementations. */
import type { AdditionalChatEngines, ChatModelSelection } from './chat-residency.ts'

/** Native operations run under the coordinator's existing generation/control queue. */
export interface LocalEngineDriver {
  provider:string
  state(model:string):ReturnType<AdditionalChatEngines['state']>
  load(model:string):Promise<unknown>
  unload(model?:string):Promise<void>
  residents():Promise<readonly string[]>
}

/** Registered drivers contain engine-specific behavior; the chat coordinator knows only this registry. */
export class LocalEngineRegistry implements AdditionalChatEngines {
  private readonly drivers=new Map<string,LocalEngineDriver>()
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
   * @returns Engine-observed residency.
   */
  state(selected:ChatModelSelection){return this.driver(selected.provider).state(selected.model)}
  /** Release other app-owned engines before loading the selected model.
   * @param selected Chat's current provider/model.
   */
  async load(selected:ChatModelSelection):Promise<void>{
    const driver=this.driver(selected.provider)
    await this.unloadAll(selected.provider)
    await driver.load(selected.model)
  }
  /** Unload one selected model and wait for the native confirmation.
   * @param selected Chat's current provider/model.
   */
  async unload(selected:ChatModelSelection):Promise<void>{await this.driver(selected.provider).unload(selected.model)}
  /** Release app-owned handles, preserving unrelated external instances.
   * @param except Provider to retain; omission releases every registered driver's owned handles.
   */
  async unloadAll(except?:string):Promise<void>{for(const driver of this.drivers.values())if(driver.provider!==except)await driver.unload()}
  /** Read native inventory; does not install or start engines.
   * @returns Provider-qualified resident model identities.
   */
  async residents():Promise<ChatModelSelection[]>{
    const result:ChatModelSelection[]=[]
    for(const driver of this.drivers.values())
      for(const model of await driver.residents()) result.push({ provider:driver.provider,model })
    return result
  }
}
