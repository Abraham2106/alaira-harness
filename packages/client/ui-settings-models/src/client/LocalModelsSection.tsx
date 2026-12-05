/** Local engines, persistent library and online catalogue inside Settings. */
import { useId, useState } from 'react'
import { Button, Tag, SegmentedControl, IconRefreshOutlineRegular, IconFollowsystemOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type { LocalModelsKey } from './local-models-copy.ts'
import { refreshLocalModels, type LocalSnapshot } from './local-models-api.ts'
import css from './LocalModelsSection.module.css'
import { LocalProfilesPanel } from './LocalProfilesPanel.tsx'
import { LocalConfigurationPanel } from './LocalConfigurationPanel.tsx'
import { LocalEnginePanel } from './LocalEnginePanel.tsx'
import { LocalLibraryPanel } from './LocalLibraryPanel.tsx'
import { LocalMarketplacePanel } from './LocalMarketplacePanel.tsx'
import { explainProviderGate } from './provider-gate.ts'

export interface LocalModelsInjected {
  t: (key: LocalModelsKey) => string
  request: (path: string, body: object) => Promise<unknown>
  autoUseAfterDownload?: boolean
  saveAutoUseAfterDownload?: (enabled: boolean) => void
}
type Props = PropsRuntime<'settings.section'> & InjectFace<LocalModelsInjected>

export function LocalModelsSection({
  useResource,
  useSessions,
  request,
  t,
  close,
  autoUseAfterDownload = false,
  saveAutoUseAfterDownload,
}: Props) {
  const sessionId = useSessions(state => Object.values(state.byId).find(session => (session.retainedBy.mainView ?? 0) > 0)?.id)
  const [metricsOpen,setMetricsOpen]=useState(false)
  const [autoUse, setAutoUse] = useState(autoUseAfterDownload)
  const bytes = (value?: number): string =>
    value === undefined ? '—' : value < 1073741824
      ? `${(value / 1048576).toFixed(1)} ${t('mib')}`
      : `${(value / 1073741824).toFixed(1)} ${t('gib')}`
  const tabsId = useId()
  const [view, setView] = useState<'engines' | 'library' | 'marketplace'>(
    'engines',
  )
  const [revision, setRevision] = useState(0)
  const [catalogRevision, setCatalogRevision] = useState(0)
  const [folder, setFolder] = useState<string | undefined>()
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState<string | undefined>()
  const [repo, setRepo] = useState<string | undefined>()
  const [quantFilter, setQuantFilter] = useState('')
  const [fitOnly, setFitOnly] = useState(false)
  const [maxSize, setMaxSize] = useState('')
  const [targetEngine, setTargetEngine] = useState('')
  const [assessModel, setAssessModel] = useState<string | undefined>()
  const [migrate, setMigrate] = useState(false)
  const [draftSpace, setDraftSpace] = useState<number | undefined>()
  const [busy, setBusy] = useState(false)
  const [preparingChat, setPreparingChat] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const resource = useResource<'alaira-models'>(
    'dsh-resource://alaira-models/state',
  )
  const catalog = useResource<'alaira-catalog'>(
    query === undefined || view !== 'marketplace'
      ? 'none:'
      : `dsh-resource://alaira-catalog/search?q=${encodeURIComponent(query)}&refresh=${catalogRevision}`,
  )
  const publishers = useResource<'alaira-publishers'>(
    view !== 'marketplace'
      ? 'none:'
      : 'dsh-resource://alaira-publishers/list',
  )
  const files = useResource<'alaira-files'>(
    repo === undefined || view !== 'marketplace'
      ? 'none:'
      : `dsh-resource://alaira-files/repo?repo=${encodeURIComponent(repo)}&refresh=${catalogRevision}`,
  )
  const snapshot = resource.value
  const chatResource=useResource<'alaira-chat'>(sessionId&&view==='engines'?`dsh-resource://alaira-chat/state?sessionId=${encodeURIComponent(sessionId)}&refresh=${revision}`:'none:')
  const chat=chatResource.value?.sessionId===sessionId?chatResource.value:undefined
  const configuration=useResource<'alaira-configuration'>(sessionId&&view==='engines'&&(chat?.provider==='alaira-llamacpp'||chat?.provider==='alaira-qvac'||chat?.provider==='alaira-ollama')?`dsh-resource://alaira-configuration/state?sessionId=${encodeURIComponent(sessionId)}&refresh=${revision}&provider=${encodeURIComponent(chat.provider)}&state=${chat.state}&model=${encodeURIComponent(chat.model)}`:'none:')
  const metricsResource=useResource<'alaira-metrics'>(sessionId&&metricsOpen&&view==='engines'&&chat?.provider.startsWith('alaira-')?`dsh-resource://alaira-metrics/state?sessionId=${encodeURIComponent(sessionId)}&refresh=${revision}&model=${encodeURIComponent(chat.model)}`:'none:')
  const metrics =
    metricsResource.value?.model === chat?.model &&
    metricsResource.value?.provider === chat?.provider &&
    metricsResource.value?.sessionId === sessionId
      ? metricsResource.value
      : undefined
  const milliseconds=(value:number|null|undefined)=>value==null?'—':`${(value/1000).toFixed(2)} s`
  const profileResource=useResource<'alaira-profiles'>(sessionId&&view==='engines'?`dsh-resource://alaira-profiles/list?sessionId=${encodeURIComponent(sessionId)}&refresh=${revision}&provider=${encodeURIComponent(chat?.provider??'')}&model=${encodeURIComponent(chat?.model??'')}`:'none:')
  const selected=sessionId?(chat?.provider.startsWith('alaira-')?{ engine:chat.provider.slice('alaira-'.length),model:chat.model }:null):snapshot?.selected??null
  const downloadedModel = (job: LocalSnapshot['downloads'][number]) => snapshot?.library.find(model => job.sha256 && model.sha256 === job.sha256 && model.size === job.totalBytes && JSON.stringify(model.parts) === JSON.stringify(job.parts))
  const chatInstallation = preparingChat ? snapshot?.engines.find(engine => engine.id === 'llamacpp')?.installation : undefined
  const assessment = useResource<'alaira-fit'>(assessModel === undefined || view !== 'library' ? 'none:' : `dsh-resource://alaira-fit/model?model=${encodeURIComponent(assessModel)}&refresh=${revision}`)
  async function mutate(path: string, body: object, destination: string | undefined | null = sessionId): Promise<void> {
    setBusy(true)
    const prepareChat = path === '/activate' || path === '/chat/use'
    setPreparingChat(prepareChat)
    setError('')
    setNotice('')
    try {
      await request(path === '/activate' && destination ? '/chat/use' : path,
        path === '/activate' && destination ? { ...body, sessionId: destination }
          : path === '/download' && autoUse && destination ? { ...body, useInSessionId: destination } : body)
      refreshLocalModels()
      setNotice(t(prepareChat ? 'chatReady' : 'completed'))
      setRevision(value => value + 1)
    } catch (failure) {
      setError(explainProviderGate(failure instanceof Error ? failure.message : String(failure), t('gatedHost')))
    } finally {
      setBusy(false)
      setPreparingChat(false)
    }
  }
  const fitLabel = (status?: string): string =>
    t(
      status === 'fits'
        ? 'fits'
        : status === 'tight'
          ? 'tight'
          : status === 'insufficient'
            ? 'insufficient'
            : 'unknown',
    )
  return (
    <section className={css.root} aria-busy={busy}>
      <header className={css.header}>
        <div><h2>{t('title')}</h2><p>{t('localModelsSubtitle')}</p></div>
        <Button
          variant="outline"
          type="button"
          disabled={busy}
          aria-label={t('refresh')}
          onClick={() => {
            refreshLocalModels()
            setRevision(value => value + 1)
            setCatalogRevision(value => value + 1)
          }}
        >
          <IconRefreshOutlineRegular />
        </Button>
      </header>
      {(busy || notice) && <div className={css.notice} role="status">{busy ? t(preparingChat ? 'preparingChat' : 'working') : notice}</div>}
      {chatInstallation?.status === 'installing' && <div className={css.folder}>
        <progress aria-label={t('installing')} {...(chatInstallation.totalBytes ? { value: chatInstallation.receivedBytes ?? 0, max: chatInstallation.totalBytes } : {})} />
        <div className={css.row}><small>{bytes(chatInstallation.receivedBytes)} / {bytes(chatInstallation.totalBytes)}</small><Button variant="outline" onClick={() => { void request('/engine/install/cancel', { engine: 'llamacpp' }).catch((failure) => { setError(explainProviderGate(failure instanceof Error ? failure.message : String(failure), t('gatedHost'))) }) }}>{t('cancelInstall')}</Button></div>
      </div>}
      {error && (
        <p className={css.error} role="alert">
          {error}
        </p>
      )}
      {resource.status === 'failed' && (
        <p className={css.error} role="alert">
          {t('unavailable')} {resource.failure?.message}{' '}
          <Button
            variant="outline"
            type="button"
            onClick={() => {
              setRevision(value => value + 1)
            }}
          >
            {t('retry')}
          </Button>
        </p>
      )}
      {!snapshot ? (
        resource.status !== 'failed' && <p>{t('loading')}</p>
      ) : (
        <>
          <SegmentedControl
            id={tabsId}
            className={css.tabs}
            label={t('title')}
            value={view}
            disabled={busy}
            options={(['engines', 'library', 'marketplace'] as const).map(
              tab => ({ value: tab, label: t(tab) }),
            )}
            onChange={setView}
          />
          {view === 'engines' && <LocalEnginePanel tabsId={tabsId} snapshot={snapshot} busy={busy} mutate={mutate} t={t} chooseModel={() => setView('library')} selected={selected} chat={chat} sessionId={sessionId} checking={Boolean(sessionId&&!chat&&chatResource.status!=='failed')} chatError={chatResource.status==='failed'?chatResource.failure?.message:undefined} bytes={bytes} close={close} />}
          {view==='engines'&&sessionId&&configuration.value?.requested.modelId===chat?.model&&configuration.value?.provider===chat?.provider&&configuration.value?.sessionId===sessionId&&configuration.value&&<LocalConfigurationPanel key={`${chat?.provider}/${chat?.model}`} configuration={configuration.value} sessionId={sessionId} busy={busy} mutate={mutate} t={t}/>}
          {view==='engines'&&configuration.status==='failed'&&<p className={css.error} role="alert">{configuration.failure?.message}</p>}
          {view==='engines'&&sessionId&&profileResource.value?.sessionId===sessionId&&profileResource.value?.provider===chat?.provider&&profileResource.value?.model===chat?.model&&profileResource.value&&<LocalProfilesPanel snapshot={profileResource.value} sessionId={sessionId} busy={busy} mutate={mutate} t={t}/>}
          {view==='engines'&&profileResource.status==='failed'&&<p className={css.error} role="alert">{profileResource.failure?.message}</p>}
          {view==='engines'&&sessionId&&chat?.provider.startsWith('alaira-')&&<details className={`${css.details} ${css.preference}`} onToggle={event=>setMetricsOpen(event.currentTarget.open)}>
            <summary><IconFollowsystemOutlineRegular/>{t('performanceMetrics')}</summary>
            {metricsResource.status==='failed'?<p className={css.error} role="alert">{metricsResource.failure?.message}</p>:!metrics?<p className={css.muted}>{t('loading')}</p>:<>
              {metrics.request?.finishReason==='max-tokens'&&<p role="status"><Tag tone="warning">{t('outputLimitReached')}</Tag></p>}
              <dl className={css.hardwareFacts}>
                <dt>{t('requestedOutputMetric')}</dt><dd>{metrics.request?.requestedMaxTokens?.toLocaleString()??'—'}</dd>
                <dt>{t('preparationTimeMetric')}</dt><dd>{milliseconds(metrics.preparation?.milliseconds)}</dd>
                <dt>{t(metrics.provider==='alaira-lmstudio'?'sdkLoadTimeMetric':'loadTimeMetric')}</dt><dd>{milliseconds(metrics.loadMs)}</dd>
                <dt>{t('firstOutputMetric')}</dt><dd>{milliseconds(metrics.request?.firstOutputMs)}</dd>
                <dt>{t('nativeDecodeRateMetric')}</dt><dd>{metrics.request?.nativeTiming?.tokensPerSecond?.toFixed(2)??'—'}</dd>
                <dt>{t('nativePromptTimeMetric')}</dt><dd>{milliseconds(metrics.request?.nativeTiming?.promptMilliseconds)}</dd>
                <dt>{t('tokenRateMetric')}</dt><dd>{metrics.request?.effectiveTokensPerSecond?.toFixed(2)??'—'}</dd>
                <dt>{t('outputTokensMetric')}</dt><dd>{metrics.request?.outputTokens?.toLocaleString()??'—'}</dd>
                <dt>{t('systemRamMetric')}</dt><dd>{bytes(metrics.memory.ramUsedBytes)} / {bytes(metrics.memory.ramTotalBytes)}</dd>
                <dt>{t('harnessRamMetric')}</dt><dd>{bytes(metrics.memory.harnessRssBytes)}</dd>
                <dt>{t('deviceVramMetric')}</dt><dd>{metrics.memory.gpu?`${bytes(metrics.memory.gpu.usedBytes)} / ${bytes(metrics.memory.gpu.totalBytes)} · ${metrics.memory.gpu.name}`:'—'}</dd>
              </dl>
              <p className={css.muted}>{t('metricsScope')}</p>
              <small>{t('sampledAtMetric')}: {new Date(metrics.memory.sampledAt).toLocaleTimeString()}</small>
            </>}
          </details>}
          {view === 'engines' && <details className={`${css.details} ${css.preference}`}>
            <summary><IconFollowsystemOutlineRegular />{t('memoryBehavior')}</summary>
            <div className={css.filters}>
              <label><input type="checkbox" checked={autoUse} disabled={busy} onChange={(event) => {
                const enabled = event.currentTarget.checked
                try {
                  saveAutoUseAfterDownload?.(enabled)
                  setAutoUse(enabled)
                } catch (failure) {
                  setError(failure instanceof Error ? failure.message : String(failure))
                }
              }} />{t('autoUseAfterDownload')}</label>
            </div>
            <div className={css.filters}>
              <label><input type="checkbox" checked={snapshot.settings.autoLoadOnChatOpen === true} disabled={busy}
                onChange={(event) => { void mutate('/chat/settings', { autoLoadOnChatOpen: event.currentTarget.checked, maxResidentModels: snapshot.settings.maxResidentModels ?? 1 }) }} />{t('chatAutoLoad')}</label>
              <label>{t('chatMaxModels')}<select value={snapshot.settings.maxResidentModels ?? 1} disabled={busy}
                onChange={(event) => { void mutate('/chat/settings', { autoLoadOnChatOpen: snapshot.settings.autoLoadOnChatOpen === true, maxResidentModels: Number(event.currentTarget.value) }) }}>
                <option value={1}>1</option><option value={2}>2</option>
              </select></label>
            </div>
          </details>}
          {view === 'engines' && <details className={`${css.details} ${css.preference}`}>
            <summary><IconFollowsystemOutlineRegular />{t('storage')}<span className={css.summaryMeta}>{t('disk')} {bytes(draftSpace ?? snapshot.hardware.diskAvailableBytes)}</span></summary>
            <form
              className={css.folder}
              onSubmit={(event) => {
                event.preventDefault()
                void mutate('/settings', {
                  modelsRoot: folder ?? snapshot.settings.modelsRoot,
                  migrate,
                })
              }}
            >
              <label htmlFor="alaira-model-folder">{t('folder')}</label>
              <div className={css.inline}>
                <input
                  id="alaira-model-folder"
                  value={folder ?? snapshot.settings.modelsRoot}
                  onChange={(event) => {
                    setFolder(event.target.value)
                    setDraftSpace(undefined)
                  }}
                  onBlur={(event) => {
                    const path = event.currentTarget.value
                    if (!/^[A-Za-z]:[\\/]/.test(path) && !path.startsWith('/')) return
                    void request('/storage/space', { modelsRoot: path }).then((result) => {
                      const value = result && typeof result === 'object' && 'diskAvailableBytes' in result ? result.diskAvailableBytes : undefined
                      setDraftSpace(typeof value === 'number' ? value : undefined)
                    }).catch((failure) => { setError(failure instanceof Error ? failure.message : String(failure)) })
                  }}
                  required
                />
                <Button variant="outline" type="submit" disabled={busy}>
                  {t('save')}
                </Button>
              </div>
              <small>{t('disk')}: {bytes(draftSpace ?? snapshot.hardware.diskAvailableBytes)}</small>
              {snapshot.settings.proposedModelsRoot && <div className={css.inline}>
                <small>{t('proposedFolder')}: {snapshot.settings.proposedModelsRoot}</small>
                <Button variant="outline" type="button" disabled={busy} onClick={() => { setFolder(snapshot.settings.proposedModelsRoot); setDraftSpace(undefined) }}>{t('useProposed')}</Button>
              </div>}
              <details className={css.help}>
                <summary>{t('details')}</summary>
                <small>{t('folderNote')}</small>
              </details>
              <label>
                <input
                  type="checkbox"
                  checked={migrate}
                  onChange={(event) => {
                    setMigrate(event.target.checked)
                  }}
                />{' '}
                {t('migrate')}
              </label>
            </form>
          </details>}
          {view === 'engines' && <details className={`${css.details} ${css.preference}`}><summary><IconFollowsystemOutlineRegular />{t('hardware')}</summary>
            <dl className={css.hardwareFacts}><dt>{t('hardware')}</dt><dd>{snapshot.hardware.cpu}</dd><dt>{t('memory')}</dt><dd>{bytes(snapshot.hardware.ramAvailableBytes)} / {bytes(snapshot.hardware.ramTotalBytes)}</dd><dt>{t('gpu')}</dt><dd>{snapshot.hardware.gpus.map(gpu=>`${gpu.name} · ${bytes(gpu.vramBytes)}`).join(', ')||t('unknown')}</dd></dl>
          </details>}
          {view === 'library' && <LocalLibraryPanel tabsId={tabsId} snapshot={snapshot} busy={busy} mutate={mutate} t={t} bytes={bytes} assessment={assessment} setAssessModel={setAssessModel} request={request} changed={()=>{ refreshLocalModels(); setRevision(value=>value+1) }} sessionId={sessionId} />}
          {view === 'marketplace' && <LocalMarketplacePanel fitLabel={fitLabel} tabsId={tabsId} snapshot={snapshot} busy={busy} mutate={mutate} t={t} bytes={bytes} draft={draft} setDraft={setDraft} setQuery={setQuery} setRepo={setRepo} setRevision={setCatalogRevision} catalog={catalog} publishers={publishers} repo={repo} files={files} quantFilter={quantFilter} setQuantFilter={setQuantFilter} fitOnly={fitOnly} setFitOnly={setFitOnly} maxSize={maxSize} setMaxSize={setMaxSize} targetEngine={targetEngine} setTargetEngine={setTargetEngine} />}
          {snapshot.downloads.length > 0 && (
            <details className={`${css.details} ${css.preference}`} open={snapshot.downloads.some(job=>job.status==='downloading'||job.status==='queued')}>
              <summary>{t('downloads')}<span className={css.summaryMeta}>{snapshot.downloads.length}</span></summary>
              <ul className={css.list}>
                {snapshot.downloads.map(job => (
                  <li key={job.id}>
                    <div className={css.row}>
                      <strong>{job.file ?? job.id}</strong>
                      <span>
                        {t(
                          [
                            'completed',
                            'failed',
                            'downloading',
                            'paused',
                            'cancelled',
                            'queued',
                          ].includes(job.status)
                            ? (job.status as LocalModelsKey)
                            : 'unknown',
                        )}
                      </span>
                    </div>
                    <progress
                      aria-label={job.file ?? job.id}
                      {...(job.totalBytes ? { value: job.receivedBytes, max: job.totalBytes } : {})}
                    />
                    <small>
                      {bytes(job.receivedBytes)} / {bytes(job.totalBytes)}
                    </small>
                    {job.notice && <small>{job.notice}</small>}
                    {job.error && <p className={css.error}>{job.error}</p>}
                    {job.activationError && <p className={css.error} role="alert">{job.activationError}</p>}
                    <div className={css.inline}>
                      {job.status === 'completed' && downloadedModel(job) && <Button variant="primary" type="button" disabled={busy} onClick={() => {
                        const model = downloadedModel(job)
                        if (!model) return
                        void mutate('/activate', { engine: 'llamacpp', model: model.id })
                      }}>{t('useInChat')}</Button>}
                      {['downloading', 'queued'].includes(job.status) && (
                        <Button
                          variant="outline"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            void mutate('/download/cancel', { id: job.id })
                          }}
                        >
                          {t(job.status === 'queued' ? 'cancelDownload' : 'pause')}
                        </Button>
                      )}
                      {['paused', 'failed', 'cancelled'].includes(
                        job.status,
                      ) && (
                        <Button
                          variant="outline"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            void mutate('/download/resume', { id: job.id })
                          }}
                        >
                          {t('resume')}
                        </Button>
                      )}
                      {job.status !== 'downloading' &&
                        job.status !== 'queued' && (
                        <Button
                          variant="outline"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            void mutate('/download/delete', { id: job.id })
                          }}
                        >
                          {t('remove')}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  )
}
