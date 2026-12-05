/** Register local paths through the authenticated Host; model bytes never traverse the browser. */
import { useId, useState } from 'react'
import { Button, IconPlusOutlineRegular, IconPlayOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { LocalModelsKey } from './local-models-copy.ts'
import css from './LocalModelsSection.module.css'

interface Candidate { path:string;name:string;size:number;parts:number;missing:string[] }
interface Props {
  request: (path: string, body: object) => Promise<unknown>
  changed: () => void
  t: (key: LocalModelsKey) => string
  bytes: (size?: number) => string
  sessionId?: string | undefined
  relinkId?: string
  disabled: boolean
}
function candidates(value:unknown):Candidate[]{
  if(!value||typeof value!=='object'||!('candidates'in value)||!Array.isArray(value.candidates))throw new Error('Invalid local model discovery response')
  return value.candidates.map((row:unknown)=>{
    if(!row||typeof row!=='object'||!('path'in row)||typeof row.path!=='string'||!('name'in row)||typeof row.name!=='string'||!('size'in row)||typeof row.size!=='number'||!('parts'in row)||typeof row.parts!=='number'||!('missing'in row)||!Array.isArray(row.missing)||!row.missing.every((part:unknown)=>typeof part==='string'))throw new Error('Invalid local model candidate')
    return { path:row.path,name:row.name,size:row.size,parts:row.parts,missing:row.missing }
  })
}

/** Add one file, explore a selected folder, or repair the path of an existing external model.
 * @param props Host callbacks, active-chat identity and existing UI copy.
 * @returns Compact controls following the current library layout.
 */
export function LocalModelImport({ request,changed,t,bytes,sessionId,relinkId,disabled }:Props){
  const inputId=useId(),[path,setPath]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[found,setFound]=useState<Candidate[]|undefined>(),[limited,setLimited]=useState(false)
  async function run(action:()=>Promise<void>){setBusy(true);setError('');setNotice('');try{await action()}catch(failure){setError(failure instanceof Error?failure.message:String(failure))}finally{setBusy(false)}}
  async function scan(folder:string){const result=await request('/library/discover',{ path:folder });setFound(candidates(result));setLimited(Boolean(result&&typeof result==='object'&&'truncated'in result&&result.truncated))}
  async function pick(kind:'file'|'folder'){await run(async()=>{const result=await request('/library/pick',{ kind });if(result&&typeof result==='object'&&'path'in result&&typeof result.path==='string'){setPath(result.path);setFound(undefined);if(kind==='folder')await scan(result.path)}})}
  async function add(target:string,use:boolean){await run(async()=>{
    const result=await request(relinkId?'/library/relink':'/library/import',{ path:target,...(relinkId?{ id:relinkId }:{}),...(use&&sessionId?{ sessionId }:{}) })
    changed()
    if(result&&typeof result==='object'&&'activationError'in result&&typeof result.activationError==='string'){setError(result.activationError);setNotice(t('completed'));return}
    setNotice(t(use&&sessionId?'chatReady':'completed'))
  })}
  const waiting=busy||disabled
  return <section className={css.folder} aria-busy={busy}>
    <div className={css.row}>
      <Button variant="outline" type="button" disabled={waiting} onClick={()=>{void pick('file')}}>{t('chooseLocalFile')}</Button>
      {!relinkId&&<Button variant="outline" type="button" disabled={waiting} onClick={()=>{void pick('folder')}}>{t('chooseLocalFolder')}</Button>}
    </div>
    <form className={css.folder} onSubmit={(event)=>{event.preventDefault();void add(path,false)}}>
      <label htmlFor={inputId}>{t('localPath')}</label>
      <input id={inputId} name="modelPath" autoComplete="off" autoCapitalize="none" spellCheck={false} required value={path} disabled={waiting} onChange={(event)=>{setPath(event.currentTarget.value);setFound(undefined)}}/>
      <div className={css.row}>
        <Button variant="outline" type="submit" disabled={waiting||!path}><IconPlusOutlineRegular/>{t(relinkId?'replacePath':'import')}</Button>
        {!relinkId&&<Button variant="outline" type="button" disabled={waiting||!path} onClick={()=>{void run(()=>scan(path))}}>{t('scanFolder')}</Button>}
        {!relinkId&&sessionId&&<Button variant="primary" type="button" disabled={waiting||!path} onClick={()=>{void add(path,true)}}><IconPlayOutlineRegular/>{t('addAndUse')}</Button>}
      </div>
    </form>
    <small>{t('localHashNote')}</small>
    {busy&&<p role="status">{t('working')}</p>}
    {notice&&<p role="status">{notice}</p>}
    {error&&<p role="alert" className={css.error}>{error}</p>}
    {limited&&<p role="status">{t('scanLimited')}</p>}
    {found?.length===0&&<p>{t('noLocalModels')}</p>}
    {found&&found.length>0&&<ul>{found.map(model=><li key={model.path}>
      <div>{model.name} · {bytes(model.size)}{model.parts>1?` · ${model.parts} ${t('shards')}`:''}</div>
      {model.missing.length>0?<details><summary>{t('incompleteParts')} · {model.missing.length}</summary><ul>{model.missing.map(part=><li key={part}>{part}</li>)}</ul></details>:<div className={css.row}>
        <Button variant="outline" type="button" disabled={waiting} onClick={()=>{void add(model.path,false)}}><IconPlusOutlineRegular/>{t('import')}</Button>
        {sessionId&&<Button variant="primary" type="button" disabled={waiting} onClick={()=>{void add(model.path,true)}}><IconPlayOutlineRegular/>{t('addAndUse')}</Button>}
      </div>}
    </li>)}</ul>}
  </section>
}
