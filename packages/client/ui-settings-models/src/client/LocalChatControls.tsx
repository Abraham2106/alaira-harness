/** Explicit model memory controls beside the existing chat model selector. */
import { useSyncExternalStore } from 'react'
import { Button, IconRefreshOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { LocalChatController } from './local-chat-controller.ts'
import type { LocalModelsKey } from './local-models-copy.ts'
import css from './LocalChatControls.module.css'

/** Session-bound controller and locale-owned copy injected by the plugin. */
export interface LocalChatControlsInjected {
  controller: LocalChatController
  t: (key: LocalModelsKey) => string
}

/** Render engine-observed Load/Unload; suspended models remain unloadable.
 * @param props Session controller and translated labels.
 * @returns Compact native controls, or nothing for a remote model route.
 */
export function LocalChatControls({ controller, t }: LocalChatControlsInjected) {
  const snapshot = useSyncExternalStore(controller.store.subscribe, controller.store.getSnapshot)
  if (!snapshot.visible) return null
  const value = snapshot.value
  const loaded = value?.state === 'ready' || value?.state === 'sleeping'
  const waiting = snapshot.busy || value?.state === 'loading' || value?.state === 'unloading'
  const status = snapshot.error ?? t(waiting ? value?.state === 'unloading' ? 'chatUnloading' : 'chatLoading' : snapshot.generating ? 'chatGenerating' : loaded ? value?.state === 'sleeping' ? 'chatIdle' : 'modelLoaded' : 'modelUnloaded')
  return <div className={css.controls} aria-busy={waiting} data-local-model-controls>
    <button type="button" className={css.power} data-local-action
      disabled={waiting || !value || !value.supported}
      aria-label={t(loaded ? 'chatUnload' : 'chatLoad')}
      title={snapshot.error ?? status}
      onClick={() => { void controller.mutate(loaded ? 'unload' : 'load') }}>
      <span className={css.visual}>
        <span className={`${css.indicator} ${waiting ? css.loading : snapshot.error ? css.failed : snapshot.generating ? css.generating : loaded ? css.ready : css.unloaded}`} role="status" aria-label={status}>
          {snapshot.generating && !waiting && <><i /><i /><i /><i /></>}
        </span>
      </span>
      <svg className={css.powerIcon} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3.5v8M7 6.8a7.5 7.5 0 1 0 10 0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" /></svg>
    </button>
    {snapshot.generating && snapshot.tokensPerSecond !== undefined && <span className={css.rate} title={t('nativeDecodeRateMetric')}>{snapshot.tokensPerSecond.toFixed(1)} tok/s</span>}
    {snapshot.error && <details className={css.error}>
      <summary title={snapshot.error} aria-label={t('failed')}><span role="alert" aria-label={snapshot.error}>!</span></summary>
      <div><p>{snapshot.error}</p>
        <Button size="sm" variant="ghost" disabled={waiting} onClick={() => { if (value?.supported) void controller.mutate('load'); else controller.refresh() }}><IconRefreshOutlineRegular />{t('retry')}</Button>
        {value?.supported && value.state === 'error' && <Button size="sm" variant="ghost" disabled={waiting}
          onClick={() => { void controller.mutate('unload') }}>{t('chatUnload')}</Button>}
      </div>
    </details>}
  </div>
}
