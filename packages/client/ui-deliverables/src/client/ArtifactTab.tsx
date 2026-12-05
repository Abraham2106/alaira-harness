/** Source, immutable revisions and an isolated preview for a session artifact. */
import { useMemo, useState } from 'react'
import { Button, IconDownloadOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ArtifactRevision } from '@deepseek-ai/dsh-tool-present/types'
import { artifactPreview } from './artifact-preview.ts'
import type { NS } from './locales.ts'
import css from './ArtifactTab.module.css'

export interface ArtifactTabInjected {
  downloadArtifact: (revision: ArtifactRevision) => void
}

/** Render only complete, validated revisions; source remains available after a preview error. */
export function ArtifactTab({ useTabInfo, useResource, t, downloadArtifact }:
  PropsRuntime<'sidebar.right.pane.tab'> & PropsLocale<typeof NS> & InjectFace<ArtifactTabInjected>) {
  const { tab } = useTabInfo()
  const resource = useResource<'artifact'>(tab.contentId)
  const [selected, setSelected] = useState<number>()
  const [view, setView] = useState<'preview' | 'code'>('preview')
  const revisions = resource.value ?? []
  const current = revisions.find(row => row.revision === selected) ?? revisions.at(-1)
  const preview = useMemo(() => {
    if (!current) return undefined
    try { return { html: artifactPreview(current) } }
    catch { return { error: true } }
  }, [current])
  return <section className={css.root} aria-label={t('artifact.title')}>
    <header className={css.header}>
      <strong className={css.title}>{current?.title ?? t('artifact.title')}</strong>
      <Button size="sm" variant="toolbar" disabled={!current} title={t('artifact.downloadSource')} onClick={() => { if (current) downloadArtifact(current) }}>
        <IconDownloadOutlineRegular />{t('artifact.download')}
      </Button>
    </header>
    <div className={css.toolbar}>
      <div className={css.views} role="group" aria-label={t('artifact.view')}>
        <Button size="sm" variant={view === 'preview' ? 'primary' : 'toolbar'} aria-pressed={view === 'preview'} onClick={() => { setView('preview') }}>{t('artifact.preview')}</Button>
        <Button size="sm" variant={view === 'code' ? 'primary' : 'toolbar'} aria-pressed={view === 'code'} onClick={() => { setView('code') }}>{t('artifact.code')}</Button>
      </div>
      <label className={css.revisions}>
        <span>{t('artifact.revision')}</span>
        <select value={selected ?? 'latest'} onChange={(event) => { setSelected(event.target.value === 'latest' ? undefined : Number(event.target.value)) }}>
          <option value="latest">{t('artifact.latest')}</option>
          {revisions.map(row => <option key={row.revision} value={row.revision}>{row.revision}</option>)}
        </select>
      </label>
    </div>
    <p className={css.notice}>{t('artifact.isolated')}</p>
    {resource.status === 'failed' && <p className={css.error} role="alert">{t('artifact.readError')}</p>}
    {!current && resource.status !== 'failed' && <p role="status">{t('artifact.loading')}</p>}
    {current && (view === 'code'
      ? <pre className={css.code}><code>{current.content}</code></pre>
      : preview?.html !== undefined
        ? <iframe key={`${current.id}:${current.revision}`} className={css.frame} title={current.title} srcDoc={preview.html} sandbox="" referrerPolicy="no-referrer" />
        : <p className={css.error} role="alert">{t('artifact.previewError')}</p>)}
  </section>
}
