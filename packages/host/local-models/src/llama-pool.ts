/** Bounded app-owned native model processes; adapter serialization owns eviction versus generation. */
import type { LlamaCppEndpoint, LlamaCppModel, LlamaCppLifecycle } from './llama-engine.ts'

type NativeRuntime = Pick<LlamaCppLifecycle, 'startModel' | 'stop' | 'status' | 'install' | 'cancelInstall' | 'dispose' | 'current'>
interface Slot { runtime: NativeRuntime; model: string | undefined; used: number }

/** Reuse lifecycle instances and evict the least recently used process before loading a replacement. */
export class LlamaCppPool {
  private readonly slots: Slot[]
  private clock = 0
  private maximum = 1
  private pendingModel: string | undefined
  private readonly retiring = new Set<string>()

  constructor(factory: () => NativeRuntime) {
    this.slots = [
      { runtime: factory(), model: undefined, used: 0 },
      { runtime: factory(), model: undefined, used: 0 },
    ]
  }

  /** Current resident aliases, including native idle-sleeping processes. */
  get residentModels(): readonly string[] { return this.slots.flatMap(slot => slot.runtime.current ? [slot.runtime.current.model] : []) }

  /** Begin inference on a verified model; callers serialize this with generation and control operations.
   * @param model Library record already verified by its owner.
   * @returns The private ready endpoint.
   */
  async startModel(model: LlamaCppModel): Promise<LlamaCppEndpoint> {
    let slot = this.slots.find(entry => entry.runtime.current?.model === model.id)
    slot ??= this.slots.slice(0, this.maximum).find(entry => !entry.runtime.current)
    slot ??= (() => {
      const lru = [...this.slots.slice(0, this.maximum)].sort((a, b) => a.used - b.used)[0]
      if (!lru) throw new Error('No llama.cpp pool slot available')
      return lru
    })()
    this.pendingModel = model.id
    try {
      if (slot.runtime.current && slot.runtime.current.model !== model.id) {
        const previous = slot.runtime.current.model
        this.retiring.add(previous)
        try { await slot.runtime.stop() } finally { this.retiring.delete(previous) }
      }
      slot.model = model.id
      const endpoint = await slot.runtime.startModel(model)
      slot.used = ++this.clock
      return endpoint
    } finally { this.pendingModel = undefined }
  }

  /** Read one model's native state without waking it.
   * @param model Selected library alias.
   * @returns Real lifecycle status or undefined when no slot owns that model.
   */
  async modelStatus(model: string) {
    const slot = this.slots.find(entry => entry.model === model || entry.runtime.current?.model === model)
    if (!slot) return undefined
    const status = await slot.runtime.status()
    return { ...status, residency: this.retiring.has(model) ? 'unloading' : this.pendingModel === model ? 'loading' : status.residency }
  }

  /** Public engine summary uses the most recently used native lifecycle, never a cached ready flag. */
  async status() {
    const slot = [...this.slots].sort((a, b) => b.used - a.used)[0]
    if (!slot) throw new Error('No llama.cpp pool slot available')
    return { ...await slot.runtime.status(), residentModels: this.residentModels, maxResidentModels: this.maximum }
  }

  /** Change resident capacity, stopping excess model processes before confirming the setting.
   * @param maximum Number of concurrent native model processes, one or two.
   */
  async resize(maximum: number): Promise<void> {
    if (!Number.isInteger(maximum) || maximum < 1 || maximum > 2) throw new Error('maxResidentModels must be 1 or 2')
    for (const slot of this.slots.slice(maximum)) { await slot.runtime.stop(); slot.model = undefined }
    this.maximum = maximum
  }

  /** Stop the selected model or all owned models when omitted.
   * @param model Library alias; omission stops every app-owned process.
   * @returns Fulfillment after native exit, so process memory can be reclaimed.
   */
  async stop(model?: string): Promise<{ ok: true }> {
    for (const slot of this.slots) if (model === undefined || slot.model === model || slot.runtime.current?.model === model) {
      await slot.runtime.stop(); slot.model = undefined
    }
    return { ok: true }
  }

  /** Install the shared native executable using the existing verified installer. */
  install() {
    const primary = this.slots[0]
    if (!primary) throw new Error('No llama.cpp pool slot available')
    return primary.runtime.install()
  }
  /** Cancel only the shared install operation owned by this pool. */
  cancelInstall() {
    const primary = this.slots[0]
    if (!primary) throw new Error('No llama.cpp pool slot available')
    return primary.runtime.cancelInstall()
  }
  /** Tear down every runtime owned by this pool. */
  async dispose(): Promise<void> { for (const slot of this.slots) await slot.runtime.dispose() }
}
