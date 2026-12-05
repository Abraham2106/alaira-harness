/** Model defaults editor; drafts remain local until the owner explicitly saves. */
import { useId } from 'react'
import { Button, Tag, IconFollowsystemOutlineRegular, IconRefreshOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { LocalConfiguration } from './local-models-api.ts'
import type { LocalModelsKey } from './local-models-copy.ts'
import css from './LocalModelsSection.module.css'

interface Props {
  configuration:LocalConfiguration
  sessionId:string
  busy:boolean
  mutate:(path:string,body:object)=>Promise<void>
  t:(key:LocalModelsKey)=>string
}

/** Render separate load and generation settings with engine-confirmed values.
 * @param props Configuration, explicit mutations and locale-owned labels.
 * @returns A compact settings disclosure; blank values retain automatic defaults.
 */
export function LocalConfigurationPanel({ configuration,sessionId,busy,mutate,t }:Props) {
  const id=useId(),{ requested,applied,reloadRequired }=configuration
  const defaults=requested.requested,qvac=configuration.engine==='qvac',ollama=configuration.engine==='ollama'
  const label=(context:number,cache:string|null)=>`${context.toLocaleString()}${cache?` · ${cache}`:''}`
  return <details className={`${css.details} ${css.preference}`}>
    <summary><IconFollowsystemOutlineRegular/>{t('executionSettings')}{reloadRequired&&<Tag tone="warning">{t('reloadRequired')}</Tag>}</summary>
    <div className={css.modelTags}><Tag tone="quiet">{t(ollama?'contextPolicy':'requestedSettings')}: {label(requested.contextWindow,requested.cacheType)}</Tag><Tag tone={applied?'success':'quiet'}>{t('appliedSettings')}: {applied?label(applied.contextWindow,applied.cacheType):qvac&&configuration.state!=='unloaded'?t('nativeSettingsUnavailable'):t('modelUnloaded')}</Tag></div>
    {applied&&<small>{applied.device}</small>}
    {ollama&&<small>{t('generationReadbackUnavailable')}</small>}
    {qvac&&configuration.submitted&&<small>{t('submittedSettings')}: {configuration.submitted.load.contextWindow?.toLocaleString()} · {configuration.submitted.device}</small>}
    <form key={requested.fingerprint} method="post" onSubmit={(event)=>{
      event.preventDefault()
      const data=new FormData(event.currentTarget)
      const number=(name:string)=>{const value=data.get(name);return typeof value==='string'&&value!==''?Number(value):undefined}
      const load={ ...((number('contextWindow')===undefined)?{}:{ contextWindow:number('contextWindow') }),...(data.get('cacheType')?{ cacheType:data.get('cacheType') }:{}) }
      const generation={ ...Object.fromEntries(['maxTokens','temperature','topP'].flatMap(name=>number(name)===undefined?[]:[[name,number(name)]])),...(!qvac&&!ollama&&data.get('thinking')!==''?{ thinking:data.get('thinking')==='true' }:{}) }
      void mutate('/chat/configuration/save',{ sessionId,load,generation })
    }}>
      {!ollama&&<fieldset disabled={busy} className={css.configurationFields}><legend>{t('loadSettings')}</legend>
        <label htmlFor={`${id}-context`}>{t('configuredContext')}<input id={`${id}-context`} name="contextWindow" type="number" min={512} max={65536} step={1} defaultValue={defaults?.load.contextWindow??''} placeholder={t('automatic')} aria-describedby={`${id}-help`}/></label>
        {!qvac&&<label htmlFor={`${id}-cache`}>{t('cachePrecision')}<select id={`${id}-cache`} name="cacheType" defaultValue={defaults?.load.cacheType??''}><option value="">{t('automatic')}</option><option value="q8_0">Q8</option><option value="f16">F16</option></select></label>}
      </fieldset>}
      <fieldset disabled={busy} className={css.configurationFields}><legend>{t('generationSettings')}</legend>
        {([{ name:'maxTokens',label:'configuredOutput',min:16,max:8192,step:1 },{ name:'temperature',label:'temperatureSetting',min:0,max:2,step:0.01 },{ name:'topP',label:'topPSetting',min:0.001,max:1,step:0.001 }] as const).map(field=><label key={field.name} htmlFor={`${id}-${field.name}`}>{t(field.label)}<input id={`${id}-${field.name}`} name={field.name} type="number" min={field.min} max={field.max} step={field.step} defaultValue={defaults?.generation[field.name]??''} placeholder={t('automatic')}/></label>)}
        {!qvac&&!ollama&&<label htmlFor={`${id}-thinking`}>{t('thinkingSetting')}<select id={`${id}-thinking`} name="thinking" defaultValue={defaults?.generation.thinking===undefined?'':String(defaults.generation.thinking)}><option value="">{t('automatic')}</option><option value="true">{t('enabledSetting')}</option><option value="false">{t('disabledSetting')}</option></select></label>}
      </fieldset>
      <p id={`${id}-help`} className={css.muted}>{t(ollama?'ollamaSettingsScope':qvac?'qvacSettingsScope':'settingsScope')}</p>
      <div className={css.inline}><Button type="submit" variant="outline" disabled={busy}>{t('save')}</Button>{reloadRequired&&(applied||configuration.submitted)&&<Button type="button" variant="primary" disabled={busy} onClick={()=>{void mutate('/chat/reload',{ sessionId })}}><IconRefreshOutlineRegular/>{t('reloadModel')}</Button>}</div>
    </form>
  </details>
}
