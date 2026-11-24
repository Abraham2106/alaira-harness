import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SelfImprovingLineagePanelSnapshot } from './lineage-api.ts'
import { fetchLineagePanel } from './lineage-api.ts'

/** Inject face: the renderer binds `lineagePanel` as `useLineagePanel`. */
export interface LineagePanelFace {
  readonly hooks: {
    /** Host panel snapshot, or null while the route is missing. */
    readonly lineagePanel: SnapshotStore<SelfImprovingLineagePanelSnapshot | null>
  }
}

/** Fetches the host lineage panel into a renderer-owned snapshot store. */
export class LineagePanelController {
  private disposed = false
  private abort: AbortController | undefined
  readonly store = createSnapshotStore<SelfImprovingLineagePanelSnapshot | null>(null)

  constructor() {
    void this.probe()
  }

  /**
   * Drop in-flight work. The slot registration owns the store until unmount.
   */
  dispose(): void {
    this.disposed = true
    this.abort?.abort()
  }

  /**
   * @returns the snapshot source the Plugins page injects.
   */
  inject(): LineagePanelFace {
    return { hooks: { lineagePanel: this.store } }
  }

  private async probe(): Promise<void> {
    this.abort?.abort()
    this.abort = new AbortController()
    const { signal } = this.abort
    try {
      const panel = await fetchLineagePanel(signal)
      if (!this.disposed && !signal.aborted) this.store.set(panel)
    }
    catch {
      if (!this.disposed && !signal.aborted) this.store.set(null)
    }
  }
}
