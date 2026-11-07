/** Explicit model memory controls beside the existing chat model selector. */
import { useSyncExternalStore } from 'react'
import { Button, IconPlayOutlineRegular, IconStopFillRegular, IconRefreshOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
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
  return <div className={css.controls} aria-busy={waiting}>
    <Button size="sm" variant="toolbar" disabled={waiting || !value || !value.supported}
      title={snapshot.error ?? t(loaded ? 'chatUnload' : 'chatLoad')}
      onClick={() => { void controller.mutate(loaded ? 'unload' : 'load') }}>
      {loaded ? <IconStopFillRegular /> : <IconPlayOutlineRegular />}
      {t(waiting ? value?.state === 'unloading' ? 'chatUnloading' : 'chatLoading' : loaded ? 'chatUnload' : 'chatLoad')}
    </Button>
    {value?.supported && value.state === 'error' && <Button size="sm" variant="ghost" disabled={waiting}
      onClick={() => { void controller.mutate('unload') }}><IconStopFillRegular />{t('chatUnload')}</Button>}
    {value?.state === 'sleeping' && <span className={css.status}>{t('chatIdle')}</span>}
    {snapshot.error && <details className={css.error}>
      <summary title={snapshot.error}><span role="alert" aria-label={snapshot.error}>{t('failed')}</span></summary>
      <div>{snapshot.error}</div>
      <Button size="sm" variant="ghost" onClick={() => controller.refresh()}><IconRefreshOutlineRegular />{t('retry')}</Button>
    </details>}
  </div>
}
