/** Saved execution profiles use portable metadata, never a copy of the chat or model weights. */
import { useId, useState } from 'react'
import { Button, Tag, IconFollowsystemOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { LocalProfilesSnapshot } from './local-models-api.ts'
import type { LocalModelsKey } from './local-models-copy.ts'
import css from './LocalModelsSection.module.css'

interface Props {
  snapshot: LocalProfilesSnapshot
  sessionId: string
  busy: boolean
  t: (key: LocalModelsKey) => string
  mutate: (path: string, body: object) => Promise<void>
}

/** Offer explicit capture, import, export and restoration of exact local execution settings.
 * @param props Owner-only profile snapshots and mutation callbacks.
 * @returns A compact disclosure with no automatic loading or file upload.
 */
export function LocalProfilesPanel({ snapshot,sessionId,busy,t,mutate }:Props){
  const id=useId(),[error,setError]=useState('')
  return <details className={`${css.details} ${css.preference}`}>
    <summary><IconFollowsystemOutlineRegular/>{t('executionProfiles')}<span className={css.summaryMeta}>{snapshot.profiles.length}</span></summary>
    <p className={css.muted}>{t('profilesHelp')}</p>
    {!snapshot.captureSupported&&<p className={css.muted}>{t('profileCaptureUnsupported')}</p>}
    <div className={css.inline}>
      <Button type="button" variant="outline" disabled={busy||!snapshot.captureSupported} onClick={()=>{void mutate('/profiles/save',{ sessionId })}}>{t('saveExecutionProfile')}</Button>
      {snapshot.activeProfile&&<Button type="button" variant="ghost" disabled={busy} onClick={()=>{void mutate('/profiles/detach',{ sessionId })}}>{t('detachProfile')}</Button>}
    </div>
    <label htmlFor={id}>{t('importProfile')}<input id={id} type="file" accept="application/json,.json" disabled={busy} onChange={(event)=>{
      const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(!file)return
      setError('')
      if(file.size>16384){setError(t('profileFileLimit'));return}
      void file.text().then((raw)=>{const value:unknown=JSON.parse(raw);if(!value||typeof value!=='object'||Array.isArray(value))throw new Error(t('invalidProfile'));return mutate('/profiles/import',value)}).catch(failure=>setError(failure instanceof Error?failure.message:String(failure)))
    }}/></label>
    {error&&<p className={css.error} role="alert">{error}</p>}
    {!snapshot.profiles.length&&<p className={css.muted}>{t('noProfiles')}</p>}
    <ul className={css.engineList}>{snapshot.profiles.map(profile=><li key={profile.id}>
      <div className={css.row}><strong>{profile.definition.model}</strong>{snapshot.activeProfile===profile.id&&<Tag tone="success">{t('profileEnforced')}</Tag>}</div>
      <div className={css.engineMeta}><span>{
        profile.engine.id} · {profile.engine.version}</span><span>{profile.engine.device}</span><span>{
        new Date(profile.createdAt).toLocaleString()}</span></div>
      <small>{profile.definition.variants[0]?.sha256.slice(0,12)} · {(profile.contextWindow??profile.definition.variants[0]?.defaults.load.contextWindow)?.toLocaleString()??'—'} · {profile.tools.names.length} {t('profileTools')}</small>
      <div className={css.inline}><Button type="button" variant="outline" disabled={busy} onClick={()=>{void mutate('/profiles/restore',{ sessionId,id:profile.id })}}>{t('restoreProfile')}</Button><a href={`/api/alaira/local-models/profiles/export?id=${encodeURIComponent(profile.id)}`} download={`alaira-profile-${profile.id}.json`}>{t('exportProfile')}</a></div>
    </li>)}</ul>
  </details>
}
