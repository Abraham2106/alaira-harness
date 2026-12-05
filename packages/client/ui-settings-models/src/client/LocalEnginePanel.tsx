/** Presentational engines panel within the existing Harness settings shell. */
import { useId } from 'react'
import { Button, Tag, IconDownloadOutlineRegular, IconPlayOutlineRegular, IconStopFillRegular, IconGaugeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { LocalSnapshot } from './local-models-api.ts'
import type { LocalModelsKey } from './local-models-copy.ts'
import css from './LocalModelsSection.module.css'
import type { LocalChatState } from './local-chat-controller.ts'
import { modelQuantization } from './model-labels.ts'
import { llamaMark, qvacMark } from './engine-brand-assets.ts'
interface Props {
  tabsId: string
  snapshot: LocalSnapshot
  busy: boolean
  mutate: (path: string, body: object) => Promise<void>
  t: (key: LocalModelsKey) => string
  chooseModel: () => void
  selected:{ engine:string;model:string }|null
  chat:LocalChatState|undefined
  sessionId:string|undefined
  checking:boolean
  chatError:string|undefined
  bytes:(size?:number)=>string
  close:()=>void
}

function engineStatus(engine: LocalSnapshot['engines'][number]): LocalModelsKey {
  if (engine.id==='lmstudio'&&!engine.connected) return 'lmStudioDisconnected'
  if (engine.id==='qvac'&&engine.checked===false&&!engine.available&&!engine.pending) return 'uncheckedEngine'
  if (engine.installation?.status === 'installing') return 'installing'
  if (engine.pending || engine.residency === 'loading') return 'loading'
  switch (engine.residency) {
    case 'ready': return 'modelLoaded'
    case 'sleeping': return 'modelSleeping'
    case 'unloaded': return 'modelUnloaded'
    case 'error': return 'failed'
    default: return engine.available ? 'ready' : 'missing'
  }
}

export function LocalEnginePanel({
  tabsId,
  snapshot,
  busy,
  mutate,
  t,
  chooseModel,
  selected,
  chat,
  sessionId,
  checking,
  chatError,
  bytes,
  close,
}: Props) {
  const lmFormId=useId()
  const model =
    snapshot.library.find(row => row.id === selected?.model) ??
    snapshot.engines
      .find(row => row.id === selected?.engine)
      ?.models.find(row => row.id === selected?.model || row.name === selected?.model)
  const engine=snapshot.engines.find(row=>row.id===selected?.engine)
  const name=model?.name??selected?.model??t('noSelection')
  const stem=name.replace(/\.gguf$/i,'').replace(/-\d{5}-of-\d{5}$/i,'')
  const quant=chat?.executionProfile?.quantization??modelQuantization(name)
  const displayName=quant&&stem.toLowerCase().endsWith('-'+quant.toLowerCase())?stem.slice(0,-quant.length-1):stem
  const loaded=chat?.supported===true&&(chat.state==='ready'||chat.state==='sleeping')
  const waiting=busy||checking||chat?.state==='loading'||chat?.state==='unloading'
  const stateLabel:LocalModelsKey=checking?'chatChecking':chatError||chat?.state==='error'?'failed':chat?.state==='loading'?'chatLoading':chat?.state==='unloading'?'chatUnloading':chat?.state==='sleeping'?'chatIdle':loaded?'modelLoaded':'modelUnloaded'
  return (<div
    role="tabpanel"
    id={tabsId + '-engines-panel'}
    aria-labelledby={tabsId + '-engines'}
  >
    <section className={css.activeModel} aria-busy={waiting}>
      <div className={css.row}><span className={css.eyebrow}>{t(sessionId?'selectedForChat':'selected')}</span><Tag tone={loaded?'success':chatError||chat?.state==='error'?'danger':'neutral'}><span role="status">{t(stateLabel)}</span></Tag></div>
      <h3 className={css.modelTitle}>{checking?t('chatChecking'):displayName}</h3>
      {selected&&<div className={css.modelTags}>
        <Tag tone="outline">{engine?.name??selected.engine}</Tag>
        {model?.format&&<Tag tone="neutral">{model.format}</Tag>}
        {quant&&<Tag tone="neutral">{quant}</Tag>}
        {model&&<Tag tone="quiet">{t(model.external?'localFile':'downloadedFile')}</Tag>}
        {model?.parts&&<Tag tone="quiet">{model.parts.length} {t('shards')}</Tag>}
      </div>}
      {(model||chat?.executionProfile?.device)&&<p className={css.modelMeta}>{model&&bytes(model.size)}{model&&chat?.executionProfile?.device?' · ':''}{chat?.executionProfile?.device}</p>}
      {(chatError||chat?.error)&&<p className={css.error} role="alert">{chatError??chat?.error}</p>}
      {!selected&&!checking&&<p className={css.muted}>{t('chatNoLocalModel')}</p>}
      {(chat?.state==='loading'||chat?.state==='unloading')&&<progress aria-label={t(stateLabel)}/>}
      <div className={css.modelActions}>
        {selected?<Button variant="primary" disabled={waiting||Boolean(sessionId&&!chat?.supported)} onClick={()=>{if(loaded){close();return}void mutate('/activate',{ engine:selected.engine,model:selected.model })}}><IconPlayOutlineRegular/>{t(loaded?'useInChat':chat?.state==='error'?'retry':'chatLoad')}</Button>:<Button variant="primary" disabled={waiting} onClick={chooseModel}><IconPlayOutlineRegular/>{t('chooseModel')}</Button>}
        {(loaded||chat?.supported&&chat.state==='error')&&sessionId&&<Button variant="ghost" disabled={waiting} onClick={()=>{void mutate('/chat/unload',{ sessionId })}}><IconStopFillRegular/>{t('chatUnload')}</Button>}
        {selected&&<Button variant="ghost" disabled={busy} onClick={chooseModel}>{t('changeModel')}</Button>}
      </div>
      {model&&<details className={css.help}><summary>{t('modelDetails')}</summary><small>{model.name}</small>{model.path&&<small>{model.path}</small>}{chat?.executionProfile&&<small>{t('configuredContext')}: {chat.executionProfile.contextWindow.toLocaleString()} · {t('configuredOutput')}: {chat.executionProfile.maxTokens.toLocaleString()}</small>}</details>}
    </section>
    <h3 className={css.enginesTitle}>{t('engines')}</h3>
    <ul className={css.engineList}>
      {snapshot.engines.map(engine => (
        <li key={engine.id}>
          <div className={`${css.row} ${css.engineHeading}`}>
            <div className={css.engineIdentity}>
              {engine.id === 'llamacpp' && <span className={`${css.engineLogo} ${css.llamaLogo}`}><img src={llamaMark} alt="" /></span>}
              {engine.id === 'qvac' && <span className={`${css.engineLogo} ${css.qvacLogo}`}><img src={qvacMark} alt="" /></span>}
              {engine.id !== 'llamacpp' && engine.id !== 'qvac' && <span className={css.engineLogo}><IconGaugeOutlineRegular /></span>}
              <div className={css.engineIdentityCopy}>
                <strong>{engine.name}</strong>
                <span className={css.engineMeta}><span>{engine.models.length} {t('modelCount')}</span>{engine.version&&<span>{engine.version}</span>}{engine.deviceName&&<span>{engine.deviceName}</span>}</span>
              </div>
            </div>
            <Tag tone={engine.residency==='error'?'danger':selected?.engine===engine.id&&loaded?'success':'quiet'}>{t(selected?.engine===engine.id&&loaded?'engineInUse':engineStatus(engine))}</Tag>
          </div>
          {engine.installation?.error && <p className={css.error} role="alert">{engine.installation.error}</p>}
          {engine.installation?.status === 'installing' && <progress aria-label={`${engine.name} · ${t('installing')}`} {...(engine.installation.totalBytes ? { value: engine.installation.receivedBytes ?? 0, max: engine.installation.totalBytes } : {})} />}
          {engine.id === 'qvac' && engine.models.length > 0 && <details className={css.help}>
            <summary>{t('modelCount')} ({engine.models.length})</summary>
            <ul className={css.list}>{engine.models.map(model => <li key={model.id}>
              <strong>{model.name.replace(/\.gguf$/i, '')}</strong>
              <small>{[modelQuantization(model.name), bytes(model.size)].filter(Boolean).join(' · ')}</small>
              <Button variant="outline" disabled={busy} onClick={() => { void mutate('/activate', { engine: 'qvac', model: model.id }) }}>{t('useInChat')}</Button>
            </li>)}</ul>
          </details>}
          {(engine.error || engine.preloadError) && <details className={css.help}>
            <summary>{t('details')}</summary>
            <p className={css.muted}>{engine.error || engine.preloadError}</p>
          </details>}
          {engine.id==='lmstudio'&&<>
            {!engine.connected&&<form method="post" className={css.configurationFields} onSubmit={(event)=>{
              event.preventDefault();const data=new FormData(event.currentTarget);event.currentTarget.reset()
              void mutate('/lmstudio/connect',{ baseURL:String(data.get('baseURL')??''),apiToken:String(data.get('apiToken')??'') })
            }}>
              <label htmlFor={`${lmFormId}-url`}>{t('lmStudioAddress')}<input id={`${lmFormId}-url`} name="baseURL" type="url" required defaultValue={engine.baseURL??''} disabled={busy} autoComplete="off" spellCheck={false}/></label>
              <label htmlFor={`${lmFormId}-token`}>{t('lmStudioToken')}<input id={`${lmFormId}-token`} name="apiToken" type="password" maxLength={4096} autoComplete="off" disabled={busy}/></label>
              <Button type="submit" variant="outline" disabled={busy}>{t('lmStudioConnect')}</Button>
            </form>}
            {engine.connected&&<div className={css.inline}><Button type="button" variant="outline" disabled={busy} onClick={()=>{void mutate('/lmstudio/refresh',{})}}>{t('refresh')}</Button><Button type="button" variant="ghost" disabled={busy} onClick={()=>{void mutate('/lmstudio/disconnect',{})}}>{t('lmStudioDisconnect')}</Button></div>}
            <small className={css.muted}>{t('lmStudioHelp')}</small>
          </>}
          <div className={css.inline}>
            {engine.id==='qvac'&&<Button variant="outline" disabled={busy||engine.pending} onClick={()=>{void mutate('/engine/probe',{ engine:'qvac' })}}><IconGaugeOutlineRegular/>{t('checkEngine')}</Button>}
            {engine.installation?.status === 'installing' && <Button variant="outline" onClick={() => { void mutate('/engine/install/cancel', { engine: engine.id }) }}>{t('cancelInstall')}</Button>}
            {(engine.id === 'ollama' || engine.id === 'llamacpp') && (
              <>
                {!engine.installed && !engine.available && (
                  <Button
                    variant="outline"
                    disabled={busy || engine.pending || engine.installation?.status === 'installing'}
                    onClick={() => {
                      void mutate('/engine/install', {
                        engine: engine.id,
                      })
                    }}
                  >
                    <IconDownloadOutlineRegular />{t('installEngine')}
                  </Button>
                )}
                {engine.id === 'ollama' && engine.installed && !engine.available && (
                  <Button
                    variant="outline"
                    disabled={busy || engine.pending}
                    onClick={() => {
                      void mutate('/engine/start', {
                        engine: engine.id,
                      })
                    }}
                  >
                    <IconPlayOutlineRegular />{t('startEngine')}
                  </Button>
                )}
                {engine.id === 'llamacpp' && engine.installed && !engine.available && !selected && <Button variant="outline" disabled={busy || engine.pending} onClick={chooseModel}><IconPlayOutlineRegular />{t('chooseModel')}</Button>}
                {engine.ownedProcess && (
                  <Button
                    variant="outline"
                    disabled={busy || engine.pending}
                    onClick={() => {
                      void mutate('/engine/stop', {
                        engine: engine.id,
                      })
                    }}
                  >
                    <IconStopFillRegular />{t('stopEngine')}
                  </Button>
                )}
              </>
            )}
          </div>
          {!engine.available && (
            <a
              href={engine.installUrl}
              target="_blank"
              rel="noreferrer"
            >
              {t('officialInstall')}
            </a>
          )}
        </li>
      ))}
    </ul>
  </div>) }
