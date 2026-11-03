/** Presentational library panel within the existing Harness settings shell. */
import { Button, Tag, IconPlayOutlineRegular, IconPlusOutlineRegular, IconInfoOutlineRegular, IconTrashOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Dispatch, SetStateAction } from 'react'
import type { ResourceSnapshot } from '@deepseek-ai/dsh-client-resources/client'
import type { LocalSnapshot, LocalAssessment } from './local-models-api.ts'
import type { LocalModelsKey } from './local-models-copy.ts'
import css from './LocalModelsSection.module.css'
import { LocalModelImport } from './LocalModelImport.tsx'
import { modelQuantization } from './model-labels.ts'
interface Props {
  tabsId: string
  snapshot: LocalSnapshot
  busy: boolean
  mutate: (path: string, body: object) => Promise<void>
  t: (key: LocalModelsKey) => string
  bytes: (value?: number) => string
  assessment: ResourceSnapshot<LocalAssessment>
  setAssessModel: Dispatch<SetStateAction<string | undefined>>
  request:(path:string,body:object)=>Promise<unknown>
  changed:()=>void
  sessionId?:string|undefined
}

export function LocalLibraryPanel({
  tabsId,
  snapshot,
  busy,
  mutate,
  t,
  bytes,
  assessment,
  setAssessModel,
  request,
  changed,
  sessionId,
}: Props) { return (<div
  role="tabpanel"
  id={tabsId + '-library-panel'}
  aria-labelledby={tabsId + '-library'}
  className={css.tableScroll}
>
  <details className={css.details}><summary><IconPlusOutlineRegular />{t('importPath')}</summary>
    <LocalModelImport request={request} changed={changed} t={t} bytes={bytes} sessionId={sessionId} disabled={busy}/>
  </details>
  <table>
    <caption>{t('library')}</caption>
    <thead>
      <tr>
        <th scope="col">{t('model')}</th>
        <th scope="col">{t('size')}</th>
        <th scope="col">{t('format')}</th>
        <th scope="col">{t('engine')}</th>
        <th scope="col">{t('actions')}</th>
      </tr>
    </thead>
    <tbody>
      {snapshot.engines.filter(engine => engine.id !== 'qvac' && engine.id !== 'llamacpp').flatMap(engine =>
        engine.models.map(model => (
          <tr key={`${engine.id}:${model.name}`}>
            <th scope="row">
              {model.name}
              <div className={css.modelTags}>
                {model.format&&<Tag tone="neutral">{model.format}</Tag>}
                {modelQuantization(model.name)&&<Tag tone="outline">{modelQuantization(model.name)}</Tag>}
                <Tag tone="quiet">{t(model.external?'localFile':'downloadedFile')}</Tag>
                {model.parts&&<Tag tone="quiet">{model.parts.length} {t('shards')}</Tag>}
              </div>
              <small>{model.details?.quantization_level}</small>
            </th>
            <td>{bytes(model.size)}</td>
            <td>{model.details?.format ?? model.format ?? '—'}</td>
            <td>{engine.name}</td>
            <td>
              <Button
                variant="outline"
                type="button"
                disabled={
                  busy ||
                              !engine.available
                }
                onClick={() => {
                  void mutate('/activate', {
                    engine: engine.id,
                    model:
                                  model.id || model.name,
                  })
                }}
              >
                <IconPlayOutlineRegular />{t('useInChat')}
              </Button>
              {engine.id === 'qvac' && <Button disabled={busy} onClick={() => { setAssessModel(model.id) }}><IconInfoOutlineRegular />{t('assess')}</Button>}
            </td>
          </tr>
        )),
      )}
      {snapshot.library.map(model => (
        <tr key={model.id}>
          <th scope="row">
            {model.name}
            {model.fit && <div className={css.modelTags}><Tag tone={model.fit.state === 'no cabe' ? 'danger' : 'quiet'}>{model.fit.state}</Tag><Tag tone="outline">{model.fit.label}</Tag></div>}
            {model.fit && <small>{model.fit.reason}</small>}
            {model.fit && <small>{model.fit.assessedAt}</small>}
            {model.fit?.qvac && <small>QVAC assessModelFit: {model.fit.qvac.verdict}. {model.fit.qvac.uncertainty}</small>}
            {model.path && <details className={css.help}><summary>{t('details')}</summary><small>{model.path}</small></details>}
          </th>
          <td>{bytes(model.size)}</td>
          <td>
            {model.format ?? '—'}
            <small>
              {model.digestSource === 'published' ? t('verified') : model.sha256 ? t('localDigest') : t('pending')}
            </small>
          </td>
          <td>{snapshot.selected?.model === model.id ? snapshot.engines.find(engine => engine.id === snapshot.selected?.engine)?.name ?? snapshot.selected.engine : model.engine && ['ollama', 'qvac', 'llamacpp'].includes(model.engine) ? snapshot.engines.find(engine => engine.id === model.engine)?.name ?? model.engine : '—'}</td>
          <td>
            <Button variant="primary" disabled={busy} onClick={() => { void mutate('/activate', { engine: 'llamacpp', model: model.id }) }}><IconPlayOutlineRegular />{t('useInChat')}</Button>
            <details className={css.help}><summary>{t('moreActions')}</summary>
              {model.external&&<details><summary>{t('relinkModel')}</summary><LocalModelImport request={request} changed={changed} t={t} bytes={bytes} relinkId={model.id} disabled={busy}/></details>}
              {snapshot.engines.some(engine => engine.id === 'qvac' && engine.available) && <Button variant="outline" disabled={busy} onClick={() => { void mutate('/activate', { engine: 'qvac', model: model.id }) }}>{t('activateQvac')}</Button>}
              <Button
                variant="outline"
                type="button"
                disabled={
                  busy ||
                              !snapshot.engines.some(
                                engine =>
                                  engine.id === 'ollama' && engine.available,
                              )
                }
                onClick={() => {
                  void mutate('/library/import-ollama', {
                    id: model.id,
                    name: model.name
                      .replace(/\.gguf$/i, '')
                      .replace(/[^a-zA-Z0-9._-]/g, '-')
                      .toLowerCase(),
                  })
                }}
              >
                {t('importOllama')}
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  void mutate('/library/remove', {
                    id: model.id,
                    deleteFile: false,
                  })
                }}
              >
                <IconTrashOutlineRegular />{t('unregister')}
              </Button>
              <Button disabled={busy} onClick={() => { setAssessModel(model.id) }}><IconInfoOutlineRegular />{t('assess')}</Button>
            </details>
          </td>
        </tr>
      ))}
      {snapshot.library.length === 0 &&
                    snapshot.engines.every(
                      engine => engine.models.length === 0,
                    ) && (
        <tr>
          <td colSpan={5}>{t('noModels')}</td>
        </tr>
      )}
    </tbody>
  </table>
  {assessment.status === 'loading' && <p role="status">{t('loading')}</p>}
  {assessment.status === 'failed' && <p role="alert" className={css.error}>{assessment.failure?.message}</p>}
  {assessment.value && <section><h3>{t('nativeAssessment')}</h3><p>{t(assessment.value.assessment.verdict === 'likely-fits' ? 'likelyFits' : assessment.value.assessment.verdict === 'likely-too-large' ? 'likelyTooLarge' : 'unknown')} · {bytes(assessment.value.assessment.floorBytes)}</p><p className={css.muted}>{t('advisory')}</p><details className={css.help}><summary>{t('reasons')}</summary><ul>{assessment.value.assessment.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul><h3>{t('assumptions')}</h3><ul>{assessment.value.assessment.assumptions.map(reason => <li key={reason}>{reason}</li>)}</ul></details></section>}
</div>) }
